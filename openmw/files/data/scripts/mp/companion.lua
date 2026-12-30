-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- COMPANIONS. A recruited follower used to follow the person who recruited them on that
-- client ONLY: everyone else saw the same NPC standing where the cell left them. Several
-- main-quest and expansion arcs hand you a companion, so this is not a corner.
--
-- Why a script on the ACTOR rather than in the holder's diff loop, where every other actor
-- property is read: a global script CANNOT read AI package state for a foreign actor. That is
-- an engine limitation, not an oversight, and it is why `ActorAI` sat as dead protocol
-- surface with a server relay and nothing ever sending one. An actor's OWN local script can
-- read its own packages, so the fact travels up from here instead of being fetched.
--
-- Deliberately tiny and cheap: this runs on every NPC and creature in every loaded cell. One
-- table lookup per second, and it says nothing at all unless the answer CHANGED.
local self = require('openmw.self')
local core = require('openmw.core')
local types = require('openmw.types')
local I = require('openmw.interfaces')
local guard = require('scripts.mp.guard') -- OT3-278

-- 1 Hz. Recruiting is a dialogue action and losing a follower is a conversation or a death --
-- none of it needs a fast beat, and the cost here is multiplied by every actor in the cell.
local POLL = 1.0
local isPeer = nil -- resolved on the first update (openmw.mp answers only once the session runs)
local reportedCast = false
local hitLogArmed = false -- the peer-only hit log (onUpdate)
local hitBySent = {} -- attacker object id -> real time last reported (mpActorHitBy, kill credit)
local nextPoll = 0
-- Finding 712: every NPC of a street starts in one frame, and polled in one frame ever after. Each has its own
-- moment in the second now (a grid, or the first long frame would bring them together again).
local pollMoment = math.random() * POLL
-- The last thing we told the global script, so a follower standing still says nothing at all.
-- Starts nil, which is also "following nobody" -- so an ordinary NPC, which is almost all of
-- them, never sends a single event in its life.
local reportedId = nil
-- ...and who we are fighting, if it is a player. The client's copy of us has its AI off and
-- an empty combat state, so nothing there knew a fight was on: the player could open the rest
-- dialog mid-bite. Reported on change like the follow, and relayed the same way (ActorAI).
local reportedCombat = nil
local escortSaid = 0 -- peer diagnostic cadence (above)

-- ...and where we are travelling, if a script sent us. On a puppet the AI never runs, so the
-- top of the package stack is static -- the only thing that can change it is a dialogue result
-- ("AITravel x y z" on Goodbye), which is exactly the case that never reached the holder.
local reportedTravel = nil
-- ...and whether we have read our own travel yet. The FIRST read is what the record carried (a guard's
-- patrol, a shopkeeper's post), not a script's doing: sent as `initial` so a non-holder does not claim it.
local travelRead = false
local function travelDest()
    local ok, pkg = pcall(function() return I.AI.getActivePackage() end)
    if not (ok and pkg and pkg.type == 'Travel' and pkg.destPosition) then return nil end
    local d = pkg.destPosition
    return { x = d.x, y = d.y, z = d.z }
end

local function fightingPlayer()
    local ok, pkg = pcall(function() return I.AI.getActivePackage() end)
    if not (ok and pkg and pkg.type == 'Combat') then return nil end
    local t = pkg.target
    local okv, valid = pcall(function() return t and t:isValid() end)
    return (okv and valid) and t or nil
end

local function playerAmong(packageType)
    -- getTargets rather than getActiveTarget: a follower that is momentarily fighting, or
    -- fleeing, has Follow further down its package stack and is still a companion. Asking for
    -- the ACTIVE package would drop them the instant anything else happened and re-recruit
    -- them a second later, which would flap this event at exactly the worst moment.
    local ok, targets = pcall(function() return I.AI.getTargets(packageType) end)
    if not ok or not targets then return nil end
    for _, t in ipairs(targets) do
        if t and t:isValid() and types.Player.objectIsInstance(t) then return t end
    end
    return nil
end

-- OT3-551: does this actor follow or escort `actor` (an avatar on the peer)? Further down the
-- stack counts too (a follower that is momentarily fighting is still a companion).
local friendlyHits = {} -- attacker object id -> its blows on us while we follow it
-- Finding 968: does a blow of `aid` count? As the engine's friendlyHit (combat.cpp): while we fight
-- somebody, and not the attacker, every stray blow is forgiven, and a fight clears the count.
local function fightsAnother(aid)
    local ok, foes = pcall(function() return I.AI.getTargets('Combat') end)
    local any = false
    for _, t in ipairs(ok and foes or {}) do
        local okT, tid = pcall(function() return t.id end)
        if okT and tid == aid then return false end
        any = true
    end
    return any
end
-- Finding 1615: is there a fight already, so that a blow of `by` begins none? The engine's rule (canCommitCrimeAgainst): we fight
-- a person, or are on the way to arrest `by`. A guard who comes for a thief has a Pursue package and no Combat.
local function foughtAlready(by)
    local ask = require('openmw.mp').foughtAlready
    if ask then
        local okA, yes = pcall(ask, self.object, by)
        if okA then return yes == true end
    end
    local ok, foes = pcall(function() return I.AI.getTargets('Combat') end)
    return ok and foes ~= nil and #foes > 0
end
local function countFriendly(aid, forgives)
    if forgives and fightsAnother(aid) then friendlyHits[aid] = nil; return 1 end
    friendlyHits[aid] = (friendlyHits[aid] or 0) + 1
    return friendlyHits[aid]
end
-- OT3-808: blows withheld for a fork the server then refused land after all. heldBlows keeps the
-- withheld attacks per attacker (a few, a few seconds); the server's refusal (combat.lua
-- MP_ActorForkResult -> mpForkLand) replays them through the engine's own Hit pipeline and opens
-- landFor: that attacker's blows land natively for FORK_LAND_S instead of asking again.
local heldBlows, landFor = {}, {}
local HELD_BLOW_S, HELD_BLOW_MAX, FORK_LAND_S = 10, 4, 60
-- A blow of its own to replay later (`replay`: it was rolled and told to whoever swung already).
local function blowCopy(attack)
    local copy = {}
    for k, v in pairs(attack) do copy[k] = v end
    if type(attack.damage) == 'table' then
        copy.damage = {}
        for k, v in pairs(attack.damage) do copy.damage[k] = v end
    end
    copy.replay = true
    return copy
end
-- Finding 2786: WHAT A BLOW TAKES AFTER ARMOUR AND DIFFICULTY, as omw/combat/local.lua reckons it when it lands. The
-- first blow on somebody peaceful is withheld before that, and their copy stood up with the bare damage taken off.
local function healthTaken(attack)
    local h = type(attack.damage) == 'table' and attack.damage.health or nil
    if attack.successful ~= true or type(h) ~= 'number' or h <= 0 then return h end
    local as = { attacker = attack.attacker, damage = { health = h } }
    pcall(function()
        if not attack.ignoreArmor and I.Combat.adjustDamageForArmor then
            as.damage.health = math.max(I.Combat.adjustDamageForArmor(h), 1)
        end
        if not attack.ignoreDifficulty and I.Combat.adjustDamageForDifficulty then
            I.Combat.adjustDamageForDifficulty(as)
        end
    end)
    return as.damage.health
end
local function holdBlow(aid, attack, now)
    local list = {}
    for _, h in ipairs(heldBlows[aid] or {}) do if now - h.at <= HELD_BLOW_S then list[#list + 1] = h end end
    if #list < HELD_BLOW_MAX then list[#list + 1] = { at = now, attack = blowCopy(attack) } end
    heldBlows[aid] = list
end
local function followsActor(actor)
    local okA, aid = pcall(function() return actor and actor.id end)
    if not (okA and aid) then return false end
    for _, kind in ipairs({ 'Follow', 'Escort' }) do
        local ok, targets = pcall(function() return I.AI.getTargets(kind) end)
        if ok and targets then
            for _, t in ipairs(targets) do
                local okT, tid = pcall(function() return t.id end)
                if okT and tid == aid then return true end
            end
        end
    end
    return false
end
-- OT3-1063 (finding 018): the player ids of the avatars we follow or escort (`avatars`: the
-- mpStory section's body id -> player id), for forkrule.friendlyBy.
local function leaderPids(avatars)
    local out = {}
    for _, kind in ipairs({ 'Follow', 'Escort' }) do
        local ok, targets = pcall(function() return I.AI.getTargets(kind) end)
        if ok and targets then
            for _, t in ipairs(targets) do
                local okT, tid = pcall(function() return t.id end)
                local pid = okT and tid and avatars and avatars[tid]
                if type(pid) == 'number' then out[#out + 1] = pid end
            end
        end
    end
    return out
end

-- OT3-553: the actors this one follows or escorts that are not a player's avatar (an NPC leader):
-- they side with it (vanilla getActorsSidingWith), so a fork of it brings them in.
local function npcLeaders(avatars)
    local out = {}
    for _, kind in ipairs({ 'Follow', 'Escort' }) do
        local ok, targets = pcall(function() return I.AI.getTargets(kind) end)
        if ok and targets then
            for _, t in ipairs(targets) do
                local okT, tid = pcall(function() return t.id end)
                if okT and tid and not avatars[tid] and not types.Player.objectIsInstance(t) then out[#out + 1] = t end
            end
        end
    end
    return out
end

-- Follow, or Escort. An escort quest ("AIEscort player 0 x y z" from a dialogue result) is
-- the NPC leading the player somewhere, and it runs on the same client-only path a recruit
-- does -- so without this the pilgrim stood at the shrine on every other screen. The
-- destination is only readable off the ACTIVE package (there is no getPackages), so an
-- escort momentarily fighting is reported once it resumes -- one poll later, at most.
local function followedPlayer()
    local t = playerAmong('Follow')
    if t then return t, require('scripts.mp.shared').followEndFor(function(cb) I.AI.forEachPackage(cb) end, t.id) end -- finding 1064
    t = playerAmong('Escort')
    if not t then return nil, nil end
    -- OT3-1613 (finding 142): the Escort package anywhere in the stack, not the ACTIVE one. A fight
    -- stacks AiCombat on top and keeps the escort below it (AiCombat does not cancel others,
    -- aisequence.cpp stack), so an escort attacked on the road read as "follows nobody": the holder
    -- sent a dismissal, every viewer's puppet dropped its Escort (MP_ActorAI), and the escorting
    -- player's own client then dismissed it on the server and on the holder for good.
    local pkg = require('scripts.mp.shared').escortPackageFor(function(cb) I.AI.forEachPackage(cb) end, t.id)
    if not pkg then return nil, nil end
    local d = pkg.destPosition
    return t, { x = d.x, y = d.y, z = d.z, duration = pkg.duration or 0 }
end

-- THE ACTIVATION GATE. A Follow package does not start where it is issued: AiFollow::execute
-- (aifollow.cpp) refuses to run until the leader has been within followDistance + 384 AND in
-- line of sight, and that check only ever flips mActive ON -- miss the window and the package
-- sits inactive for its whole life while the companion stands exactly where it was recruited.
-- Single player never sees it because you recruit face to face. Here the claim travels client
-- -> server -> holder and companion.lua polls at 1 Hz, so the leader (on the peer an AVATAR,
-- a Generated: NPC) can legitimately be a thousand units away by the time the package lands --
-- recruit someone and walk off briskly and the follower never takes a step.
--
-- So: while the actor has NOT moved and its leader is back in range, hand the engine a fresh
-- Follow package and let it run its own activation check again. AiEscort has no such latch
-- (isInEscortRange is re-tested every frame and the package resumes on its own), so Follow is
-- the only one re-issued -- which also means an escort's destination is never touched.
local REISSUE_RANGE = 450 -- under the engine's own followDistance + 384, so we never guess high
local REISSUE_EVERY = 3 -- seconds between attempts: this can never become a per-frame loop
local lastPos, lastPosAt, lastReissue = nil, 0, nil

-- Is `target` a player's body here: the player itself (the recruiter's own client), or on the
-- peer an avatar (a Generated NPC; combat.lua publishes the set in the mpStory section)?
local function leaderIsPlayer(target)
    local okP, isPlayer = pcall(function() return types.Player.objectIsInstance(target) end)
    if okP and isPlayer then return true end
    local okA, isAvatar = pcall(function()
        local avatars = require('openmw.storage').globalSection('mpStory'):get('avatars')
        return avatars ~= nil and avatars[target.id] ~= nil
    end)
    return okA and isAvatar == true
end

local function reissueStalledFollow()
    local mpapi = require('openmw.mp')
    -- MP only. Vanilla single player recruits in range and must keep its exact behaviour.
    if not (mpapi.isEnabled and mpapi.isEnabled()) then return end
    local okA, pkg = pcall(function() return I.AI.getActivePackage() end)
    local okT, target = pcall(function() return pkg and pkg.type == 'Follow' and pkg.target end)
    if not (okA and okT and target and target:isValid()) then
        lastPos = nil
        return
    end
    -- OT3-680: ONLY A PLAYER'S COMPANION (bake-9 sweep, s592). The latch above is about a claim that
    -- lands late, and only a player's recruit travels as a claim. An NPC that follows another NPC
    -- by its own record (Morrowind.esm has seventy: a boss's bodyguards, a trader's guar) loads
    -- beside its leader, and standing still next to a leader who stands still is that package
    -- working. Read as "never activated", every such follower restarted its package (dropping
    -- the rest of its record's stack: startPackage cancels the others) and logged a line every
    -- REISSUE_EVERY seconds for as long as its cell was held.
    if not leaderIsPlayer(target) then
        lastPos = nil
        return
    end
    local now = core.getRealTime()
    if lastPos and now - lastPosAt < POLL * 0.95 then return end -- "standing still" is for a second (finding 712)
    local pos = self.position
    local moved = lastPos == nil or (pos - lastPos):length() > 1
    lastPos, lastPosAt = pos, now
    if moved then return end -- it is following fine; nothing to fix
    local okd, dist = pcall(function() return (target.position - pos):length() end)
    if not okd or dist >= REISSUE_RANGE then return end -- still too far for the engine to start
    -- Finding 1882: near by the numbers of two different rooms is not near (the engine would not start it either).
    if not require('scripts.mp.shared').oneSpace(self.object, target) then return end
    if lastReissue and now - lastReissue < REISSUE_EVERY then return end
    lastReissue = now
    -- Finding 1460: not said of one who stands beside a leader who stands (a Follow stops at about 200 u): it works.
    if dist > 256 and mpapi.isSystem and mpapi.isSystem() then
        print(string.format('[mp] follow re-issue on peer: %s -> %s at %.0f u (package never activated)',
            tostring(self.object.recordId), tostring(target.recordId), dist))
    end
    local shared = require('scripts.mp.shared')
    local dest = shared.followEndFor(function(cb) I.AI.forEachPackage(cb) end, target.id) -- finding 1064: where it was going
    pcall(function() I.AI.startPackage(shared.walkPackage(target, dest)) end)
end

-- #77: the holder parks an NPC someone is talking to. A distance-0 Wander stacked WITHOUT
-- cancelling goes in front of the NPC's own same-priority package (AiSequence::stack), and a
-- fight (higher priority) stays on top. Releasing removes the FIRST distance-0 Wander only:
-- ours, never a shopkeeper's own stand-still wander further down the stack.
local HOLD_MAX_S = 300
local heldSince = nil
local function releaseHold()
    heldSince = nil
    local removed = false
    pcall(function()
        I.AI.filterPackages(function(p)
            if not removed and p.type == 'Wander' and (p.distance or 0) == 0 then removed = true; return false end
            return true
        end)
    end)
end

-- OT3-900: THE ASH VAMPIRES' WEAKENING OF DAGOTH UR, as the server computes it from the fighters'
-- own `dead` facts (server/src/core/deathweakens.ts): offsets from the record, absolute
-- ({ attributes = { strength = -35, ... }, dynamic = { health = -350, ... } }). What this actor
-- already took is kept here, so a repeat changes nothing and a smaller count gives the points
-- back. An attribute never goes below 0 (what it could not take is not given back either); a
-- dynamic stat moves base and current together, as ModHealth does, and never takes health below 1.
local WEAKEN_STATS = {
    attributes = { strength = true, intelligence = true, willpower = true, agility = true, speed = true,
        endurance = true, personality = true, luck = true },
    dynamic = { health = true, magicka = true, fatigue = true },
}
local weakened = { attributes = {}, dynamic = {} }
local function applyWeaken(a)
    for part, known in pairs(WEAKEN_STATS) do
        local want = type(a[part]) == 'table' and a[part] or {}
        local have = weakened[part]
        for k in pairs(known) do
            local target = tonumber(want[k]) or 0
            if target ~= target or math.abs(target) > 10000 then target = 0 end
            local d = target - (have[k] or 0)
            if d ~= 0 then
                pcall(function()
                    if part == 'attributes' then
                        local st = types.Actor.stats.attributes[k](self)
                        local nb = math.max(0, st.base + d)
                        have[k] = (have[k] or 0) + (nb - st.base)
                        st.base = nb
                    else
                        local st = types.Actor.stats.dynamic[k](self)
                        local floor = k == 'health' and 1 or (k == 'fatigue' and -math.huge or 0)
                        st.base = math.max(k == 'fatigue' and -math.huge or 0, st.base + d)
                        st.current = math.max(floor, st.current + d)
                        have[k] = target
                    end
                end)
            end
        end
    end
end

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    engineHandlers = {
        -- OT3-278: THE HOLD OUTLIVES A RELOAD. The parking Wander is in the saved AI stack, but
        -- heldSince was not: after a reload nothing released it and the NPC stayed parked on
        -- the peer, for everyone. Saved only while held (nothing for every other actor); on
        -- load the HOLD_MAX_S cap starts again, so a lost release still lets go.
        -- OT3-900: what this actor took of the ash vampires' weakening rides along too: its stats
        -- are saved with it, so a reloaded script that forgot them would take the points twice.
        onSave = function()
            local w = nil
            for part, have in pairs(weakened) do
                for k, v in pairs(have) do
                    if v ~= 0 then w = w or { attributes = {}, dynamic = {} }; w[part][k] = v end
                end
            end
            if not heldSince and not w then return nil end
            return { held = heldSince ~= nil or nil, weakened = w }
        end,
        onLoad = function(data)
            if type(data) == 'table' and data.held == true then heldSince = core.getRealTime() end
            local w = type(data) == 'table' and type(data.weakened) == 'table' and data.weakened or nil
            for part, known in pairs(WEAKEN_STATS) do
                weakened[part] = {}
                local saved = w and type(w[part]) == 'table' and w[part] or {}
                for k in pairs(known) do
                    local v = tonumber(saved[k])
                    if v and v == v and math.abs(v) <= 10000 then weakened[part][k] = v end
                end
            end
        end,
        -- OT3-3485: `_onDue` (scriptscontainer.hpp) is onUpdate, but the engine is told when to come again. On a player's page
        -- all there is to do is the poll of once a second, for every NPC in sight; the peer watches casts in every frame.
        _onDue = (function(tick)
            return function()
                tick()
                if not isPeer then return nextPoll - core.getRealTime() end
            end
        end)(function()
            -- A CAST IS SEEN (s172). The holder's pose stream marks an attacking actor with the
            -- use bit, but a spell cast is only visible in the animation, and openmw.animation
            -- does not load in the global script that builds the stream -- so every NPC spell
            -- played on the peer and nowhere else. This script runs ON the actor, where it does
            -- load; peer only, reported on change, every frame (a cast is ~1 s).
            if isPeer == nil then
                local okp, mpapi = pcall(require, 'openmw.mp')
                isPeer = okp and mpapi.isSystem ~= nil and mpapi.isSystem() == true
            end
            -- WHAT A BLOW DID, on the peer (s164 #150: fifteen avatar swings in range and a scrib
            -- that never died, with nothing saying whether they hit, missed or were undone). One
            -- line per hit this actor takes: attacker, whether it connected, the damage.
            if isPeer and not hitLogArmed and I.Combat and I.Combat.addOnHitHandler then
                hitLogArmed = true
                -- OT3-278: the body runs guarded. A throw in it (a story section unreadable, an
                -- attacker not loaded) skipped the engine's later on-hit handlers: the hit was
                -- lost. On a throw nothing is vetoed (nil), and it is said once per 5 s.
                local function guardedHit(body)
                    return function(attack)
                        local okH, r = pcall(body, attack)
                        if okH then return r end
                        guard.log('handler', 'companion.onHit', r)
                        return nil
                    end
                end
                I.Combat.addOnHitHandler(guardedHit(function(attack)
                    local okn, who = pcall(function() return attack.attacker and attack.attacker.recordId end)
                    local d = attack.damage or {}
                    print(string.format('[mp] hit on peer: %s by %s ok=%s health=%s fatigue=%s type=%s',
                        tostring(self.object.recordId), okn and tostring(who) or '?', tostring(attack.successful),
                        tostring(d.health), tostring(d.fatigue), tostring(attack.sourceType)))
                    -- OT3-1093: THE ROLL IS SAID TO WHOEVER SWUNG. A player's blow is rolled here,
                    -- by their avatar, and only here; their own engine's roll on its puppet of us
                    -- shows nothing. global.lua sends it to the owner when the attacker is an
                    -- avatar (a miss plays vanilla's miss cue on their screen). Before any veto
                    -- below: a withheld or spared blow was still rolled.
                    -- (An avatar's body is a record this engine minted, 'Generated:...': the
                    -- filter keeps every NPC-on-NPC blow from costing a global event.)
                    if attack.attacker and not attack.replay and okn and tostring(who):lower():sub(1, 10) == 'generated:'
                        and (attack.sourceType == 'melee' or attack.sourceType == 'ranged') then
                        local okW, arm = pcall(function() return attack.weapon and attack.weapon.recordId end)
                        local okC, crit = pcall(function() return require('openmw.mp').takeCriticalBlow(attack.attacker, self.object) end) -- finding 2061
                        core.sendGlobalEvent('mpAvatarBlow', { obj = attack.attacker, ok = attack.successful == true, -- and (finding 1896):
                            victim = self.object, with = { attack.ammo or false, okW and arm or false }, crit = okC and crit or nil })
                    end
                    -- OT3-164: a story actor takes no damage from a player's avatar without a
                    -- licence for it (the server's StoryLicense, mapped by combat.lua). Returning
                    -- false stops the remaining handlers, the engine's damage among them.
                    -- OT3-269: a licensed blow on the ORIGINAL is withheld too, and the fight
                    -- forks into the attacker's phase (forkrule.lua, combat.lua onForkHit): the
                    -- shared actor never takes it; the variant starts with it taken.
                    local section = require('openmw.storage').globalSection('mpStory')
                    local aid = attack.attacker and attack.attacker.id
                    local byAvatar = aid and section:get('byAvatar') or {}
                    local avatars = aid and section:get('avatars') or {}
                    local lic = aid and byAvatar[aid]
                    -- Finding 1616: THE BLOW OF A PLAYER'S CREATURE IS THE PLAYER'S. A witness attacks a thief, the
                    -- thief's summon or hireling strikes back, and that blow asked nobody: the guild guide or the
                    -- shopkeeper of every player lay dead for all of them. The engine says whose creature it is
                    -- (playersides.hpp creatureForks says the same of its spells). Not on anybody's companion.
                    -- `hand`: the body of the player who is answerable, their own or their creature's master's.
                    local hand, owner = aid, nil
                    local sideOf = aid and not lic and not avatars[aid] and require('openmw.mp').playerSideOf
                    if sideOf then
                        local pid = sideOf(attack.attacker)
                        if type(pid) == 'number' and pid > 0 and sideOf(self.object) == 0 then
                            for body, p in pairs(section:getCopy('avatars') or {}) do
                                if p == pid then hand, owner, lic = body, pid, byAvatar[body] end
                            end
                        end
                    end
                    -- An avatar the licence does not map yet (spawned since the last push) is a
                    -- player all the same: refused until a licence says otherwise.
                    if hand and (lic or avatars[hand]) then
                        local actors = section:get('actors') or {}
                        local rid = string.lower(self.object.recordId)
                        local fr = require('scripts.mp.forkrule')
                        local info = fr.actorInfo(self.object, types) -- OT3-270: content, Respawn flag, Fight
                        info.story = actors[rid] == true
                        info.licensed = lic ~= nil and lic[rid] == true
                        info.open = section:get('open') == true -- OT3-644: an unlicensed blow forks too
                        -- OT3-551: our leader's blow is a friendly hit (the engine forgives the
                        -- first ones, Npc::onHit friendlyHit), not a fight to fork.
                        -- OT3-1063 (finding 018): and a blow of a member of our leader's party is
                        -- one too, counted per attacker (the engine's friendlyHit does the same).
                        local by = followsActor(attack.attacker) and 'leader'
                            or fr.friendlyBy(leaderPids(avatars), avatars[hand], fr.partiesFrom(section))
                        if by ~= nil then
                            -- Finding 525: never against our leader's friend, unless they duel.
                            local mayFight = require('openmw.mp').sidesMayFight
                            info.party = by == 'party' and not (mayFight and mayFight(self.object, attack.attacker))
                            info.follower, info.friendlyHits = true, countFriendly(hand, by == 'leader' or info.party)
                        end
                        local verdict = fr.decide(info)
                        local nowR = core.getRealTime()
                        if verdict == 'fork' and landFor[hand] and landFor[hand] > nowR then
                            verdict = nil -- OT3-808: the server refused this fork: the blow lands here
                        end
                        if verdict == 'spare' then
                            print(string.format('[mp] %s %s spared a hit from %s', info.party and 'companion' or 'story actor', rid, tostring(who)))
                            return false
                        elseif verdict == 'fork' then
                            print(string.format('[mp] %s: blow from %s withheld, fight forks', rid, tostring(who)))
                            holdBlow(hand, attack, nowR) -- OT3-808: replayed if the fork is refused
                            core.sendGlobalEvent('mpForkHit', { actor = self.object, attacker = attack.attacker, player = owner,
                                fought = owner and 'creature' or foughtAlready(attack.attacker) and 'self' or nil, -- findings 1615, 1616: no assault
                                attack = blowCopy(attack), -- OT3-3227
                                damage = healthTaken(attack), successful = attack.successful == true, leaders = npcLeaders(avatars), -- finding 2786
                                at = attack.hitPos and { x = attack.hitPos.x, y = attack.hitPos.y, z = attack.hitPos.z } or nil }) -- finding 2905
                            return false
                        end
                    end
                    -- Finding 963: A COMPANION IS ITS LEADER'S, AS A SUMMON IS. What reaches this line lands on
                    -- the shared body: no private copy to fight. Another player's blow does only if the two
                    -- players may fight (a duel, both flagged, the Arena: the engine's pair rule, which knows
                    -- a follower's follower and a commanded creature too). A stranger could kill a hireling,
                    -- and a friend's stray swing hurt it; now neither happened, for the engine either: no
                    -- damage, no assault, no fight.
                    local mayFight = require('openmw.mp').sidesMayFight
                    if attack.attacker and mayFight and mayFight(attack.attacker, self.object) == false then
                        print(string.format('[mp] companion %s spared a hit from %s', tostring(self.object.recordId), okn and tostring(who) or '?'))
                        return false
                    end
                    -- OT3-1220: WHERE IT LANDED, for the watchers' blood (the next bar report carries it).
                    if attack.successful and attack.hitPos and (d.health or 0) > 0 then
                        local p = attack.hitPos
                        -- Finding 633: and with what, when no player's body struck: the object the engine
                        -- keeps for HitOnMe (the ammo, else the weapon), read by a script on the watcher.
                        local by = nil
                        if not (aid and avatars[aid]) and not (okn and tostring(who):lower():sub(1, 10) == 'generated:') then
                            pcall(function() by = attack.ammo or (attack.weapon and attack.weapon.recordId) end)
                        end
                        core.sendGlobalEvent('mpActorHitPos', { actor = self.object, x = p.x, y = p.y, z = p.z, by = by })
                    elseif attack.successful and (d.fatigue or 0) > 0 then -- finding 1979: a punch
                        core.sendGlobalEvent('mpActorHitPos', { actor = self.object, punch = true })
                    end
                    -- KILL CREDIT (assists): who landed a blow, at most once a second per attacker.
                    -- global.lua resolves the attacker to a player (avatar, summon, follower).
                    if aid and attack.successful then
                        local now = core.getRealTime()
                        if not hitBySent[aid] or now - hitBySent[aid] >= 1 then
                            hitBySent[aid] = now
                            core.sendGlobalEvent('mpActorHitBy', { actor = self.object, attacker = attack.attacker })
                        end
                    end
                end))
            end
            if isPeer then
                local okc, casting = pcall(function() return require('openmw.animation').isPlaying(self, 'spellcast') end)
                casting = okc and casting == true
                if casting ~= reportedCast then
                    reportedCast = casting
                    core.sendGlobalEvent('mpActorCasting', { actor = self.object, on = casting })
                end
            end
            local now = core.getRealTime()
            if now < nextPoll then return end
            nextPoll = now + POLL - (now - pollMoment) % POLL
            -- The peer's dummy is nobody: a script's "StartCombat Player" fights an avatar here.
            if isPeer then pcall(function()
                local targets = I.AI.getTargets('Combat')
                if not targets or #targets == 0 then return end
                for aid in pairs(friendlyHits) do if fightsAnother(aid) then friendlyHits[aid] = nil end end -- finding 968
                local section = require('openmw.storage').globalSection('mpStory')
                local avatars = section:get('avatars') or {}
                local shared = require('scripts.mp.shared')
                -- OT3-541: only a player this actor can see: an avatar of another phase never
                -- saw the scene (a fork's fight, a quest stage it has not reached).
                local mpapi = require('openmw.mp')
                local okMine, mine = pcall(mpapi.refPhases, self.object)
                local keep = shared.dummyCombatRetarget(targets,
                    function(t) return t ~= nil and types.Player.objectIsInstance(t) end,
                    function()
                        local best, bestD = nil, 8192
                        for _, a in ipairs(require('openmw.nearby').actors) do
                            local okTheirs, theirs = pcall(mpapi.refPhases, a)
                            -- OT3-1063 (finding 525): a follower told to fight "the player" fights its
                            -- leader, never the leader's friend who stands nearer.
                            if avatars[a.id] and shared.oneSpace(self.object, a) and not types.Actor.isDead(a)
                                and (mpapi.sidesMayFight == nil or mpapi.sidesMayFight(self.object, a))
                                and shared.phasesMeet(okMine and mine or nil, okTheirs and theirs or nil) then
                                local d = (a.position - self.position):length()
                                if d < bestD then best, bestD = a, d end
                            end
                        end
                        return best
                    end)
                if not keep then return end
                I.AI.removePackages('Combat')
                for _, t in ipairs(keep) do I.AI.startPackage({ type = 'Combat', target = t, cancelOther = false }) end
                print(string.format('[mp] %s: scripted fight on the peer dummy -> %s', tostring(self.object.recordId),
                    keep[1] and tostring(keep[1].recordId) or 'dropped (no avatar near)'))
            end) end

            -- Parked for a conversation (#77): the hold is on top of the stack, so nothing the
            -- reports below would read is true of the NPC. A lost release must not park it
            -- for good: a conversation is minutes, not an afternoon.
            if heldSince then
                if now - heldSince < HOLD_MAX_S then return end
                releaseHold()
            end

            reissueStalledFollow()

            -- Diagnostic on the PEER only: an escorting/following NPC says where it is with
            -- its charge every few seconds (s123). Silent for everything else.
            local mpapi = require('openmw.mp')
            if mpapi.isSystem and mpapi.isSystem() then
                local okA, pkg = pcall(function() return I.AI.getActivePackage() end)
                if okA and pkg and (pkg.type == 'Escort' or pkg.type == 'Follow' or pkg.type == 'Pursue') then
                    escortSaid = (escortSaid or 0) + 1
                    if escortSaid % 5 == 1 then
                        local t = pkg.target
                        local okd, d = pcall(function() return (t.position - self.position):length() end)
                        local okp, dp = pcall(function() return (pkg.destPosition - self.position):length() end)
                        -- OT3-278: the leader may be a handle not loaded here; its recordId threw
                        -- and skipped the combat, travel and follow reports below.
                        local okr, leader = pcall(function() return t and tostring(t.recordId) or 'none' end)
                        print(string.format('[mp] %s on peer: %s leader=%s at %s; dest %s away; pos=(%.0f,%.0f,%.0f)',
                            pkg.type, tostring(self.object.recordId), okr and leader or '?',
                            okd and string.format('%.0f', d) or '?', okp and string.format('%.0f', dp) or '?',
                            self.position.x, self.position.y, self.position.z))
                    end
                end
            end
            -- Combat first: independent of following, and its own change key.
            local foe = fightingPlayer()
            local foeId = foe and foe.id or nil
            -- Finding 1435: and the other players on its list, whom it goes for next.
            local others, ids = nil, {}
            if foe then
                local okT, all = pcall(function() return I.AI.getTargets('Combat') end)
                for _, t in ipairs(okT and all or {}) do
                    local okI, id = pcall(function() return t:isValid() and t.id or nil end)
                    if okI and id and id ~= foeId and not ids[id] and leaderIsPlayer(t) then
                        others = others or {}
                        others[#others + 1], ids[id], ids[#ids + 1] = t, true, tostring(id)
                    end
                end
                table.sort(ids)
            end
            local key = foeId and foeId .. '|' .. table.concat(ids, ',') or nil
            if key ~= reportedCombat then
                reportedCombat = key
                core.sendGlobalEvent('mpActorCombat', { actor = self.object, target = foe, others = others })
            end

            local dest = travelDest()
            local destKey = dest and string.format('%.0f,%.0f,%.0f', dest.x, dest.y, dest.z) or nil
            if destKey ~= reportedTravel then
                reportedTravel = destKey
                if dest then core.sendGlobalEvent('mpActorTravel', { actor = self.object, dest = dest, initial = not travelRead }) end
            end
            travelRead = true

            local target, escort = followedPlayer()
            -- Compared by ID, not by object: two reads of the same actor are different Lua
            -- values, so comparing the objects would report a change every single tick.
            -- The kind is part of the key: Follow -> Escort of the same player is a change.
            -- And where a Follow ends (finding 1064): the next line may send them somewhere else, or nowhere.
            local id = target and ((escort and escort.follow ~= true and 'escort:' or 'follow:') .. tostring(target.id)
                .. (escort and escort.follow and string.format('@%.0f,%.0f,%.0f,%s', escort.x, escort.y, escort.z, escort.cell or '') or '')) or nil
            if id == reportedId then return end
            reportedId = id
            -- Scenario mirror (s114): the last follow fact this actor reported.
            pcall(function() require('openmw.mp').set('companionReport', tostring(self.object.recordId) .. '=' .. tostring(id)) end)
            -- On the peer this is the holder's own NPC changing its mind: worth a line (s123).
            local mpapi = require('openmw.mp')
            if mpapi.isSystem and mpapi.isSystem() then
                local okA, pkg = pcall(function() return I.AI.getActivePackage() end)
                print(string.format('[mp] companion report on peer: %s -> %s active=%s dest=%s', tostring(self.object.recordId), tostring(id),
                    tostring(okA and pkg and pkg.type), tostring(okA and pkg and pkg.destPosition)))
            end

            -- The GLOBAL script decides whether we are the cell's authority and whether this
            -- is worth putting on the wire. This script only knows a fact about itself.
            core.sendGlobalEvent('mpActorFollow', { actor = self.object, target = target, escort = escort })
        end),
    },
    eventHandlers = {
        -- OT3-553: the peer forked `victim` for a player's attack (combat.askSiders). Do we side
        -- with it (follow or escort it)? Then we come to its aid: the global script decides
        -- whether we join the fork (combat.onForkSider). Silent for everyone else.
        mpForkSider = function(data)
            if not isPeer or type(data) ~= 'table' or not data.victim then return end
            if followsActor(data.victim) then
                core.sendGlobalEvent('mpForkSiderYes', { actor = self.object, victim = data.victim, playerId = data.playerId })
            end
        end,
        -- OT3-808: the server refused the fork our withheld blows asked for (combat.lua
        -- MP_ActorForkResult): replay them through the engine's Hit pipeline (the onHit handler
        -- above now lets them through) and let this attacker's next blows land for FORK_LAND_S.
        mpForkLand = function(data)
            if not isPeer or type(data) ~= 'table' or not data.attacker then return end
            local okA, aid = pcall(function() return data.attacker.id end)
            if not (okA and aid) then return end
            local now = core.getRealTime()
            landFor[aid] = now + FORK_LAND_S
            local held = heldBlows[aid] or {}
            heldBlows[aid] = nil
            for _, h in ipairs(held) do
                if now - h.at <= HELD_BLOW_S then pcall(function() self.object:sendEvent('Hit', h.attack) end) end
            end
        end,
        -- OT3-1063 (finding 400): global.lua's bootQuietTick holds the default start's actors still
        -- until the restore teleports the player home (bootquiet.lua), then lets them go.
        MP_BootQuiet = function(data)
            pcall(function() self:enableAI(not (type(data) == 'table' and data.on == true)) end)
        end,
        MP_DialogueHold = function(data)
            -- Said, so a "they walked off mid-conversation" report can be traced: did the hold
            -- reach this body, and did the park take (prod 2026-10-23).
            local okA, pkg = pcall(function() return I.AI.getActivePackage() end)
            print(string.format('[mp] dialogue hold %s on %s: active=%s held=%s', data.on and 'ON' or 'off',
                tostring(self.object.recordId), tostring(okA and pkg and pkg.type), tostring(heldSince ~= nil)))
            if data.on then
                if heldSince then return end
                local ok, err = pcall(function() I.AI.startPackage({ type = 'Wander', distance = 0, cancelOther = false }) end)
                if not ok then print('[mp] dialogue hold park FAILED: ' .. tostring(err)) end
                if ok then heldSince = core.getRealTime() end
            elseif heldSince then
                releaseHold()
            end
        end,
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- Scenario probe (s114): what this actor's AI stack looks like from its own script.
        mpTestFollowProbe = function()
            local out = {}
            local okA, pkg = pcall(function() return I.AI.getActivePackage() end)
            out[#out + 1] = 'active=' .. tostring(okA and pkg and pkg.type or (okA and 'none' or ('ERR:' .. tostring(pkg))))
            local okT, targets = pcall(function() return I.AI.getTargets('Follow') end)
            out[#out + 1] = 'followTargets=' .. tostring(okT and targets and #targets or ('ERR:' .. tostring(targets)))
            if okT and targets and targets[1] then
                local t = targets[1]
                out[#out + 1] = 'first=' .. tostring(t.recordId) .. '/player=' .. tostring(types.Player.objectIsInstance(t))
            end
            local n = 0
            pcall(function() I.AI.filterPackages(function(p) n = n + 1; out[#out + 1] = 'pkg:' .. tostring(p.type); return true end) end)
            pcall(function() require('openmw.mp').set('followProbe', table.concat(out, ' ')) end)
        end,
        -- @testhook end
        -- THE BARS A HANDOFF HANDS US. Dynamic-stat setters are Self-gated (mwlua/stats.cpp),
        -- so the holder cannot write a snapshot's health onto an actor from the global script
        -- -- it threw inside a pcall, and every actor a new holder took over came back at
        -- whatever health its own engine had, a half-dead bandit at full. This script is on
        -- every NPC and creature already, so the write lands here.
        mpSetStats = function(dyn)
            if type(dyn) ~= 'table' then return end
            local bars, fx = dyn, nil
            if dyn.fx then bars, fx = require('scripts.mp.shared').putBack(types.Actor, self.object, dyn) end -- finding 2764
            pcall(function()
                local d = types.Actor.stats.dynamic
                local map = { hp = 'health', mp = 'magicka', ft = 'fatigue' }
                for k, statName in pairs(map) do
                    local v = bars[k]
                    if v then
                        local stat = d[statName](self)
                        if v.b then stat.base = v.b end
                        if v.c then stat.current = v.c end
                    end
                end
            end)
            for _, f in ipairs(fx or {}) do -- the bars are written before the next step of the actor, these act in it
                pcall(function() types.Actor.activeSpells(self):add({ id = f.id, effects = f.effects, magnitudes = f.magnitudes,
                    elapsed = f.elapsed, quiet = true }) end)
            end
            -- Fight/Flee/Alarm from ActorDisposition (actors.lua): Self-gated like the bars.
            for k, v in pairs(type(dyn.ai) == 'table' and dyn.ai or {}) do
                pcall(function() types.Actor.stats.ai[k](self).base = v end)
            end
            if dyn.mc then pcall(function() types.NPC.stats.skills.mercantile(self).base = dyn.mc end) end -- finding 732
        end,
        -- OT3-291: the parts of a client-class script's order (scriptorders.lua) that only the
        -- actor's own script may write: AI settings, dynamic stats and spells are Self-gated,
        -- and stopping ONE fight needs this actor's package stack. Holder only.
        MP_ScriptOrderSelf = function(data)
            if type(data) ~= 'table' then return end
            local a = type(data.args) == 'table' and data.args or {}
            if data.kind == 'wander' then
                pcall(function() I.AI.startPackage({ type = 'Wander', distance = data.range or 0, duration = data.duration or 0 }) end)
            elseif data.kind == 'stopcombat' then
                -- The reporter's fight ends; so does every fight with an NPC or a creature
                -- (finding 064: a script's "Falco Galenus"->StopCombat after the Baslod fight it
                -- started). A fight with ANOTHER player goes on: their story is not the reporter's.
                local t, npcs = data.target, data.npcs == true
                local keeps = require('scripts.mp.shared').stopCombatKeeps
                pcall(function()
                    I.AI.filterPackages(function(p) return keeps(p, t, npcs, leaderIsPlayer) end)
                end)
                -- Finding 3845: whom it remembers striking goes too, or, while it fights anybody else,
                -- the engine's next look round (Actors::engageCombat) begins this fight again.
                pcall(function()
                    local mpapi = require('openmw.mp')
                    if mpapi.forgetStruck then mpapi.forgetStruck(self.object, t, npcs) end
                end)
            elseif data.kind == 'fightagain' then -- finding 536: said again for a newcomer
                pcall(function()
                    for _, t in ipairs(I.AI.getTargets('Combat')) do
                        if t == data.target then
                            -- Finding 1433: one our own engine had begun is the simulator's now.
                            local mpapi = require('openmw.mp')
                            if mpapi.fightSaid then mpapi.fightSaid(self.object) end
                            return
                        end
                    end
                    I.AI.startPackage({ type = 'Combat', target = data.target })
                end)
            elseif data.kind == 'fightover' then -- finding 1304: it ended while this player was away
                pcall(function() if #I.AI.getTargets('Combat') > 0 then I.AI.removePackages('Combat') end end)
            elseif data.kind == 'chaseagain' then -- finding 863: a guard's way to an arrest, said to a new engine
                pcall(function()
                    local p = I.AI.getActivePackage()
                    if p and p.type == 'Pursue' and p.target == data.target then return end
                    I.AI.startPackage({ type = 'Pursue', target = data.target })
                end)
            elseif data.kind == 'aisetting' then
                pcall(function()
                    local stat = types.Actor.stats.ai[a.setting](self)
                    local v = a.op == 'mod' and stat.base + (a.value or 0) or (a.value or 0)
                    stat.base = math.max(0, math.min(100, v))
                end)
            elseif data.kind == 'stat' and require('scripts.mp.shared').resistOrder(a.stat, a.op, a.value) then
                pcall(function() -- finding 1572: ModResist<effect>, as the opcode does it
                    local id, v = require('scripts.mp.shared').resistOrder(a.stat, a.op, a.value)
                    types.Actor.activeEffects(self):modify(v, id)
                end)
            elseif data.kind == 'stat' and require('scripts.mp.shared').baseStatOrder(a.stat, a.op, a.value, 0) then
                -- Finding 065: Set/Mod<Attribute> or <Skill> (karrodScript, ColonyAssassin, mastriusScript).
                pcall(function()
                    local baseStatOrder = require('scripts.mp.shared').baseStatOrder
                    local isAttr = require('scripts.mp.shared').BASE_ATTRIBUTES[string.lower(a.stat)]
                    local st = isAttr and types.Actor.stats.attributes[string.lower(a.stat)](self)
                        or types.NPC.stats.skills[string.lower(a.stat)](self)
                    local _, nb = baseStatOrder(a.stat, a.op, a.value, st.base)
                    if nb then st.base = nb end
                end)
            elseif data.kind == 'stat' then
                -- SetHealth / ModMagicka / ModCurrentFatigue as the opcodes do, except that an
                -- order never takes health below 1: a lethal change is the kill path's, not this.
                pcall(function()
                    local stat = types.Actor.stats.dynamic[a.stat](self)
                    local v = tonumber(a.value) or 0
                    local floor = a.stat == 'health' and 1 or (a.stat == 'fatigue' and -math.huge or 0)
                    if a.op == 'set' then
                        stat.base = math.max(floor, v)
                        stat.current = math.max(floor, v)
                    elseif a.op == 'mod' then
                        local base = stat.base + v
                        stat.base = a.stat == 'fatigue' and base or math.max(1, base)
                        stat.current = math.max(floor, stat.current + v)
                    elseif a.op == 'modcurrent' then
                        stat.current = math.max(floor, stat.current + v)
                    end
                end)
            elseif data.kind == 'weaken' then -- OT3-900 (server-made: scriptorders.lua, variants.lua)
                applyWeaken(a)
            elseif data.kind == 'spell' and type(a.spell) == 'string' then
                pcall(function()
                    local spells = types.Actor.spells(self)
                    if a.added == false then spells:remove(a.spell) else spells:add(a.spell) end
                end)
            end
        end,
        -- A merchant's equipment after its stock was rewritten (objects.lua equipPending).
        -- setEquipment is Self-gated, so the global script hands the slots over.
        mpSetEquipment = function(slots)
            if type(slots) == 'table' then pcall(types.Actor.setEquipment, self, slots) end
        end,
    },
})
