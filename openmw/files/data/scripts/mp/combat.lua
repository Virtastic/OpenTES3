-- M5 combat hub (GLOBAL context; wired from scripts/mp/global.lua).
-- See server/PROTOCOL.md §M5. Authority model (TES3MP-equivalent): the ATTACKER's client
-- detects the hit, the VICTIM's owner applies it. Raw PRE-mitigation damage travels; armor,
-- difficulty, resistances and sounds are applied exactly once on the victim by the engine's
-- own untouched combat pipeline (files/data-mw/scripts/omw/combat/local.lua).
--
-- Outbound: puppet.lua registers an I.Combat onHit handler on every puppet (remote players
-- and remote-authority NPCs). Because handlers run last-registered-first
-- (openmw_aux.util.callEventHandlers iterates in reverse) and our script attaches at
-- runtime, ours runs FIRST and returns false — cancelling all local damage — after
-- forwarding the raw attack here.
-- Inbound: we re-emit the stock `Hit` local event on the real victim, so the builtin
-- pipeline runs verbatim for our own player and for actors under our authority.
local hitFwdCount = 0 -- test mirror: forwarded hits this session (combat.lua fwd)
local core = require('openmw.core')
local types = require('openmw.types')
local util = require('openmw.util')
local mp = require('openmw.mp')
local worldmp = require('scripts.mp.world')
local variants = require('scripts.mp.variants') -- OT3-268: routed hits land on the variant
local reconcile = require('scripts.mp.reconcile') -- OT3-1063 finding 264: absorbSum (pure)
local forkrule = require('scripts.mp.forkrule') -- OT3-269: a licensed blow on an original forks

local combat = {}

-- injected by global.lua: {playerFn, ownIdFn, puppetObjOf, epochOf, isHolderOf,
--                          cellKeyOfObj, isPvpEnabled}
local deps = nil
-- OT3-164: story actors and who may hurt them, from the server's StoryLicense (peer only).
-- actors: {recordId=true}; byPlayer: {[playerId string]={recordId=true}}. Empty = no veto.
local story = { actors = {}, byPlayer = {} }
-- OT3-169: see MP_CombatSpellHit.
local function idSet(ids) local s = {} for _, id in ipairs(ids) do s[id] = true end return s end
local MIND = { 'commandhumanoid', 'commandcreature', 'frenzyhumanoid', 'frenzycreature', 'calmhumanoid',
    'calmcreature', 'demoralizehumanoid', 'demoralizecreature', 'rallyhumanoid', 'rallycreature' }
local NEVER_ON_PLAYERS = idSet(MIND)
for _, id in ipairs({ 'divineintervention', 'almsiviintervention', 'recall', 'mark', 'soultrap',
    'telekinesis', 'open', 'lock' }) do NEVER_ON_PLAYERS[id] = true end
local NEVER_ON_ACTORS = idSet({ 'commandhumanoid', 'frenzyhumanoid', 'divineintervention',
    'almsiviintervention', 'recall', 'mark' })

local lastHitTaken = nil -- diagnostic mirror for the scenarios

-- MIND SPELLS ON A SHARED ACTOR (Calm, Demoralize, Rally, Frenzy/Command Creature; Command and
-- Frenzy Humanoid never land at all). One actor serves every player, so one player's Calm took
-- another's fight away and a Frenzy turned a creature or a guard on whoever stood near. The
-- conservative rule: on a SHARED actor a mind effect lands only when the actor fights nobody
-- else -- it is not in combat with another player (its foe is the caster, or no player);
-- Frenzy also never lands while another player stands within MIND_CLEAR_RANGE (the creature
-- would turn on them), and never on a guard. Frenzy and Command never land on a peaceful creature the
-- game placed (finding 881). A private copy (a forked fight's variant) is the
-- caster's own: everything lands there. Returns the refusal reason, or nil.
local MIND_GATED = { calmhumanoid = true, calmcreature = true, demoralizehumanoid = true, demoralizecreature = true,
    rallyhumanoid = true, rallycreature = true, frenzycreature = true, commandcreature = true,
    turnundead = true } -- finding 1794: it raises Flee, as Demoralize does
local MIND_CLEAR_RANGE = 2048
-- OT3-1063 findings 962 and 964: ANOTHER PLAYER'S SUMMON, COMPANION OR COMMANDED CREATURE, on the peer:
-- the body stands on the side of a player `attackerId` may not fight (the engine's one pair rule,
-- mp.sidesMayFight). False for an actor of the world, one's own, and in a duel.
function combat.anothers(victim, attackerId)
    local body = attackerId ~= nil and deps and deps.puppetObjOf and deps.puppetObjOf(tonumber(attackerId)) or nil
    if not (body and mp.sidesMayFight) then return false end
    local ok, may = pcall(mp.sidesMayFight, body, victim)
    return ok and may == false
end
local function sameParty(a, b)
    a, b = tonumber(a), tonumber(b)
    local ok, parties = pcall(function() return forkrule.partiesFrom(require('openmw.storage').globalSection('mpStory')) end)
    if not (a and b and ok and type(parties) == 'table') then return false end
    local mine = parties[string.format('%.0f', a)]
    return mine ~= nil and mine == parties[string.format('%.0f', b)]
end
-- Finding 1790: KIND SPELLS IN SPITE. Invisibility, Chameleon, Levitate, Restore, Reflect and the like carry no
-- Harmful flag, so nothing asked whom they were cast on: a stranger's Invisibility took a merchant or a quest
-- person off everybody's screen for as long as the spell ran, and one who stood by could heal and shield the
-- enemy somebody was fighting. On an actor everybody shares: nobody hides or lifts it, nobody but the party of the
-- one who fights it helps it, and nobody makes a hostile one stronger before the others come. Cures land (quests
-- ask for them), and so does all of it on a private copy and on a companion of one's own or the party's.
-- Finding 2534: but nobody else's Dispel or cure ends the Paralyze, Soultrap or poison of the player it fights; and
-- somebody a quest brought in, whom all at its stage see, is asked that one question too, for every spell of these.
-- Returns the reason, or nil.
local HIDES = idSet({ 'invisibility', 'chameleon', 'levitate' })
local SHIELDS = idSet({ 'shield', 'fireshield', 'frostshield', 'lightningshield', 'reflect', 'spellabsorption', 'sanctuary' })
local FREES = idSet({ 'dispel', 'cureparalyzation', 'curepoison' })
-- The one person whose own script waits for such a spell (finding 2147).
local WAITS_TO_BE_HIDDEN = require('scripts.mp.effectfx').WAITS_TO_BE_HIDDEN
function combat.kindRefusal(victim, attackerId, effectId)
    local id = string.lower(tostring(effectId))
    local heals = id:sub(1, 7) == 'restore'
    local strengthens = SHIELDS[id] or id:sub(1, 7) == 'fortify' or id:sub(1, 6) == 'resist'
    if attackerId == nil or not (HIDES[id] or FREES[id] or heals or strengthens) then return nil end
    -- Finding 1549: a summon and a commanded creature are in no list of followers: the engine says whose they are.
    local okS, side = pcall(function() return mp.playerSideOf and mp.playerSideOf(victim) end)
    if okS and type(side) == 'number' and side > 0 and (side == tonumber(attackerId) or sameParty(side, attackerId)) then return nil end
    if combat.friendlyLeaders(victim, attackerId) ~= nil then return nil end
    if HIDES[id] and combat.anothers(victim, attackerId) then return 'another player\'s companion' end
    if variants.isVariant(victim) then return nil end
    local quests = forkrule.actorInfo(victim, types).phaseOnly
    if HIDES[id] and not quests then
        if WAITS_TO_BE_HIDDEN[string.lower(tostring(victim.recordId))] then return nil end
        return 'everybody shares them'
    end
    local okA, actorsMod = pcall(require, 'scripts.mp.actors')
    local foe = okA and actorsMod.combatFoeOf and actorsMod.combatFoeOf(victim) or nil
    if foe ~= nil and tostring(foe) ~= tostring(attackerId) and not sameParty(foe, attackerId) then return 'fights another player' end
    local okF, own = pcall(function() return types.Actor.stats.ai.fight(victim).base end)
    if strengthens and not quests and (okF and tonumber(own) or 0) >= forkrule.HOSTILE_FIGHT then return 'an enemy of everybody' end
    return nil
end
function combat.mindRefusal(victim, attackerId, effectId)
    local id = string.lower(tostring(effectId))
    if not MIND_GATED[id] or attackerId == nil then return nil end
    -- Finding 964: none of these is flagged Harmful, so nothing else stopped them, and a stranger's Command
    -- Creature led somebody's Golden Saint or pack animal away. Asked before the copies: a bought
    -- animal is its owner's private one, and a party friend sees it. A friend's Calm, Demoralize
    -- and Rally stay as they were (an area of theirs reaches the friend's companion too).
    if combat.anothers(victim, attackerId) and (id == 'commandcreature' or id == 'frenzycreature'
        or combat.friendlyLeaders(victim, attackerId) ~= 'party') then
        return 'another player\'s companion'
    end
    if variants.isVariant(victim) then return nil end
    local okA, actorsMod = pcall(require, 'scripts.mp.actors')
    local foe = okA and actorsMod.combatFoeOf and actorsMod.combatFoeOf(victim) or nil
    if foe ~= nil and tostring(foe) ~= tostring(attackerId) then
        -- OT3-1063 (finding 413): a Calm or Demoralize on the actor fighting a PARTY friend is the
        -- caster helping that friend (vanilla: calming a companion's attacker), not taking a
        -- stranger's fight. Rally, Frenzy and Command stay refused: they turn the actor on the friend.
        local helps = id == 'calmhumanoid' or id == 'calmcreature' or id == 'demoralizehumanoid' or id == 'demoralizecreature' or id == 'turnundead'
        if not (helps and sameParty(attackerId, foe)) then return 'fights another player' end
    end
    if id == 'frenzycreature' or id == 'commandcreature' then
        local okG, guard = pcall(function()
            return types.NPC.objectIsInstance(victim) and string.lower(types.NPC.record(victim).class or '') == 'guard'
        end)
        if okG and guard then return 'a guard' end
    end
    -- OT3-1063 finding 881: A PEACEFUL CREATURE THE GAME PLACED IS EVERYBODY'S, as every humanoid is.
    -- Creeper, the mudcrab merchant, Yagrum Bagarn, Krazzt and Vivec are creatures to the engine. A
    -- Command made the shared one follow the caster and forget his own spot (AiFollow resets the
    -- wander home), so he stayed where he was left, for everybody, through restarts; a Frenzy put
    -- his Fight over 80 for a while and the next blow killed the shared one instead of a private
    -- copy. Judged by his own (base) Fight. Hostile and levelled creatures are commanded as before,
    -- and so is a copy only the caster's world has.
    if id == 'frenzycreature' or id == 'commandcreature' then
        local info = forkrule.actorInfo(victim, types)
        local okF, own = pcall(function() return types.Actor.stats.ai.fight(victim).base end)
        if info.content and not info.phaseOnly and (okF and tonumber(own) or 0) < forkrule.HOSTILE_FIGHT then
            return 'a peaceful creature of the world'
        end
    end
    if id == 'frenzycreature' then
        local caster = deps and deps.puppetObjOf(tonumber(attackerId))
        local okN, near = pcall(function()
            for _, other in ipairs(require('openmw.world').activeActors) do
                local pid = combat.avatarPlayerOf(other)
                if pid and tostring(pid) ~= tostring(attackerId) and other ~= caster and require('scripts.mp.shared').oneSpace(other, victim) -- finding 1883
                    and (other.position - victim.position):length() <= MIND_CLEAR_RANGE then return true end
            end
            return false
        end)
        if okN and near then return 'another player is near' end
    end
    return nil
end

-- --------------------------------------------------------------- outbound

-- Raw attack forwarded from a puppet's onHit handler (see puppet.lua). `data.victim` is the
-- puppet object itself (a GameObject serializes as its RefNum through the event, so we get a
-- resolvable object back here).
-- OT3-1093: THE PEER'S VERDICT ON OUR OWN BLOW. Our engine's roll on a puppet is cosmetic (the
-- peer's avatar rolls the blow that lands), so it shows nothing; the peer tells us how its roll
-- went (AvatarBlow -> SelfBlow {ok}) and the body our swing met plays vanilla's miss cue on a miss
-- (puppet.lua mpBlowMissed). The contact is the last puppet our own player's swing or arrow met;
-- a verdict older than CONTACT_S after it answers nothing (that swing met nothing here).
-- Finding 1918: that guess is for a verdict that does not say whom the blow struck. One contact is
-- kept, so on a line slower than the blows follow each other the next swing took its place: the first
-- verdict answered the second contact, the second none, and with two enemies the wrong body got it.
-- The peer names the body (ref, net or pid) and the verdict goes there, whatever was met here since.
combat.CONTACT_S = 1.5
local contact = { obj = nil, at = 0, misses = 0 }
function combat.noteContact(data, now)
    if type(data) ~= 'table' or data.byMe ~= true or data.mpTest or not data.victim then return end
    contact.obj, contact.at = data.victim, now or core.getRealTime()
    contact.met = (contact.met or 0) + 1 -- what our own picture says we struck; s2367 holds the peer's word against it
    pcall(function() mp.set('selfMet', tostring(contact.met)) end)
end
function combat.onSelfBlow(data, now)
    if type(data) ~= 'table' then return end
    now = now or core.getRealTime()
    -- Finding 2061: the words of a critical blow belong to the blow that landed, not to our own engine's roll.
    local crit = data.ok ~= false and tonumber(data.crit) or 0
    if crit % 2 == 1 then
        pcall(function() deps.playerFn():sendEvent('MP_ScriptMessage', { text = core.getGMST('sTargetCriticalStrike') }) end)
    end
    local obj
    if data.ref ~= nil or data.net ~= nil or data.pid ~= nil then -- finding 1918
        obj = deps.struckBody and deps.struckBody(data) or nil
        if not obj then return end -- not in view here: nobody else's body answers for it
    else
        obj = contact.obj
        if not obj or now - contact.at > combat.CONTACT_S then contact.obj = nil; return end
        contact.obj = nil -- one verdict answers one contact
    end
    local okV, isValid = pcall(function() return obj:isValid() end)
    if not (okV and isValid) then return end
    if data.ok ~= false then -- OT3-1167: the peer's hit is the one HitOnMe follows
        pcall(function() obj:sendEvent('mpBlowLanded', { critical = crit >= 2 or nil }) end)
        contact.hits = (contact.hits or 0) + 1
        return
    end
    pcall(function() obj:sendEvent('mpBlowMissed', {}) end)
    contact.misses = contact.misses + 1
    pcall(function() mp.set('selfMiss', tostring(contact.misses)) end)
end

function combat.onPuppetHit(data)
    combat.noteContact(data) -- OT3-1093
    -- Phase 4C: WHEN THE PEER SIMULATES, THE AVATAR'S OWN SWING COMPUTES MELEE. The owner's
    -- use bit rides the input tier; the peer's engine swings the avatar and resolves the hit
    -- against the actors it holds -- armor, difficulty, hit chance and all, with no client
    -- assertion in the loop. So a REAL swing here is cancel-only: puppet.lua already
    -- returned false to stop the local ghost damage, and forwarding it as well would land
    -- the blow twice. The relay survives for ONE caller: the test hooks (mpTest), which
    -- keep s51/s58 policing the relay machinery itself. Degraded mode (no peer) does not
    -- forward either -- the puppet keeps its intercept armed and the swing simply cancels
    -- (puppet.lua MP_Detach, backlog 328); only the sim peer ever holds a cell.
    -- Phase 4C, closed form: the peer's avatar swings and resolves EVERY melee (PvE and PvP)
    -- natively against the actors it holds, so a real client swing is always cancel-only --
    -- puppet.lua already returned false to stop local ghost damage; forwarding it too lands
    -- the blow twice. This also closes the window the old hasHolder check missed: before
    -- ActorAuthorityInfo arrived hasHolder was false and the swing forwarded AND the avatar
    -- hit = double damage. Only the TEST hooks (mpTest) still ride the relay, keeping
    -- s51/s58 as its regression guard; magic (onPuppetSpellHit) is unaffected -- the avatar
    -- does not cast. Degraded mode (no peer) means no melee until the peer returns, by design.
    if not data.mpTest then return end
    -- Mirror for the scenarios: which address a test swing went out under, or why it did not.
    -- ...and a running count: a page-side clear of the mirror does not stick (the value is
    -- re-read from the engine), so a scenario that stings once and then swings for real
    -- compares the COUNT before and after (s164).
    local function fwd(why) hitFwdCount = hitFwdCount + 1; pcall(function() mp.set('hitFwd', why); mp.set('hitFwdCount', tostring(hitFwdCount)) end) end
    local target
    if data.playerId then
        -- Player victim. PvP off: cancel — the server drops these anyway, but suppressing
        -- locally keeps the attacker's client honest (no ghost damage).
        -- ...unless duels are on, as onPuppetSpellHit already allows (OT3-163): an accepted
        -- duel is consent with pvp off, and only the server knows who duels (the pvp plugin
        -- judges the hit there). This return was the only gate left without that exemption,
        -- so every hitp: in a duel under the shipped rules (pvp = false, duels = true) was
        -- dropped here with no line anywhere: OT3-977, the s995 playtest's downed beat (OT3-159,
        -- 2026-11-28) logged pvp.duel_start and then nothing for 60 s.
        if not deps.isPvpEnabled() and not (deps.duelsEnabled and deps.duelsEnabled()) then
            pcall(function() mp.set('hitFwd', 'pvp-off') end) -- why, not a count: nothing went out
            return
        end
        target = { playerId = data.playerId }
    elseif data.victim and data.victim:isValid() then
        -- Actor victim: owned by that cell's authority holder. The server guards actor
        -- targets with (cellKey, epoch) exactly like the Actor* family.
        local cellKey = deps.cellKeyOfObj(data.victim)
        if not cellKey then
            -- Nothing to address the target with. Rare, and genuinely undeliverable.
            print('[mp] combat: victim has no cell, hit not forwarded')
            fwd('no-cell')
            return
        end
        -- THE EPOCH IS OPTIONAL ON THE WIRE, AND THIS USED TO REFUSE TO SEND WITHOUT ONE.
        --
        -- server/src/core/combat.ts only validates the epoch `if (target.epoch !== undefined)`
        -- and proves presence by proximity instead, precisely because "the attacker is usually
        -- a NON-holder, and until it has seen an ActorAuthorityInfo/Grant for that cell it has
        -- no legal epoch to quote". The server was relaxed for that case; this side never was,
        -- so it dropped the hit itself on a condition the server had stopped caring about.
        --
        -- That is not a lost message, it is a lost SWING. puppet.lua's onHit interceptor has
        -- already returned false and cancelled the entire local damage chain by the time we get
        -- here, so refusing to forward means the attack does nothing at all: no damage, no
        -- miss, no sound, no blood — the player swings through the target and the game says
        -- nothing. Send it and let the server decide; it is the one holding the authority
        -- table, and quoting a stale epoch is the only thing it actually needs protecting from.
        local epoch = deps.epochOf(cellKey)
        local netId = deps.netIdOf and deps.netIdOf(data.victim)
        target = { ref = (not netId) and data.victim or nil, net = netId, cellKey = cellKey }
        if epoch then target.epoch = epoch end
    else
        return
    end

    local body = {
        target = target,
        damage = data.damage or {},
        strength = data.strength or 0,
        sourceType = data.sourceType or 'Unspecified',
        successful = data.successful == true,
    }
    -- Optional descriptive fields (the server only sanity-checks them).
    if data.weaponId then body.weaponId = data.weaponId end
    if data.ammoId then body.ammoId = data.ammoId end
    if data.hitPos then body.hitPos = data.hitPos end
    fwd(target.net and ('net:' .. tostring(target.net)) or (target.playerId and 'player' or 'ref'))
    mp.sendEvent('CombatHit', body)
end

-- Spell damage forwarded from a puppet (see puppet.lua forwardMagicHits). Same addressing
-- rules as onPuppetHit: a player victim needs PvP on, an actor victim is addressed by cell.
-- The server has always implemented CombatSpellHit; until now no client ever sent one.
-- CHARM IS THE CASTER'S. Dialogue and haggling run on the caster's own client against its
-- puppet of the NPC, and the puppet seam (spelleffects.cpp) forwards every effect to the peer
-- without adding its magnitude locally -- so a Charm moved the peer's NPC and never the
-- disposition the caster talks to. The caster's engine gets the magnitude on its own puppet for
-- the effect's duration (activeEffects:modify from this global script), and nobody else's does:
-- per caster by construction. The peer still applies it (its own NPC), harmlessly.
-- Returns the timer handle's undo (tests); nil when nothing was applied.
-- Finding 2420: `key` names the spell and its effect. The same spell cast again takes the place of the one that
-- runs, as in the engine (ActiveSpells::addToSpells); each cast was added to the last, and four Charms of 30 were 120.
-- Finding 2421: and it does not run out in the middle of the talk it was cast for. The original stands still while two
-- people talk, so a Charm of 5 seconds (Zenithar's Whisper) holds for the whole conversation; no menu stops time here.
local CHARM_TALK_S = 0.5
local charms = {} -- victim id .. '|' .. key -> undo of the Charm that runs
function combat.localCharm(victim, magnitude, duration, key)
    if mp.isSystem() then return nil end
    local mag = math.floor((tonumber(magnitude) or 0) + 0.5)
    local dur = tonumber(duration) or 0
    if mag <= 0 or dur <= 0 or not (victim and types.NPC.objectIsInstance(victim)) then return nil end
    local slot = key ~= nil and tostring(victim.id) .. '|' .. tostring(key) or nil
    if slot and charms[slot] then charms[slot]() end
    local ok = pcall(function() types.Actor.activeEffects(victim):modify(mag, 'charm') end)
    if not ok then return nil end
    local undone = false
    local function undo()
        if undone then return end
        undone = true
        if slot and charms[slot] == undo then charms[slot] = nil end
        pcall(function() if victim:isValid() then types.Actor.activeEffects(victim):modify(-mag, 'charm') end end)
    end
    if slot then charms[slot] = undo end
    local function runOut()
        if undone then return end
        local okT, talking = pcall(function() return require('scripts.mp.actors').inTalkWith(victim) end)
        if okT and talking == true
            and pcall(function() require('openmw.async'):newUnsavableSimulationTimer(CHARM_TALK_S, runOut) end) then return end
        undo()
    end
    pcall(function() require('openmw.async'):newUnsavableSimulationTimer(dur, runOut) end)
    return undo
end

-- A FORWARDED SPELL HIT IS ONE MESSAGE, AND THE SERVER COUNTS MESSAGES. Its own spell-hit bucket
-- is 8 a second with a burst of 20 (combat.ts HITS_PER_SEC / HITS_BURST, plus the other targets of
-- one cast), so anything past that is dropped there anyway -- but it has already been counted
-- against limits.msgsPerSec, and a sustained overrun of that is a terminal RATE disconnect. Live
-- 2026-11-19: puppets re-reported their own constant-effect gear every frame, about 350 messages a
-- second, and the player was kicked within seconds of entering the cell, on every login. The
-- engine no longer parks those (spelleffects.cpp); this keeps any other repeat below the kick.
-- A browser's own bucket only: the sim peer is exempt from the message budget.
local SPELL_FWD_PER_SEC, SPELL_FWD_BURST = 10, 40
local spellFwd = { tokens = SPELL_FWD_BURST, at = nil, shed = 0 }
local function spellFwdAllowed()
    if mp.isSystem() then return true end
    local ok, now = pcall(core.getRealTime)
    if not ok or type(now) ~= 'number' then return true end
    local b = spellFwd
    if b.at then b.tokens = math.min(SPELL_FWD_BURST, b.tokens + math.max(0, now - b.at) * SPELL_FWD_PER_SEC) end
    b.at = now
    if b.tokens < 1 then
        b.shed = b.shed + 1
        return false
    end
    b.tokens = b.tokens - 1
    return true
end

-- OT3-1063 (finding 263): the hits of a forwarded cast that can land on this kind of target
-- (the never-tables above, keyed like the server's effectKey: lowercased, no '_').
function combat.landableEffects(effects, toPlayer)
    local never = toPlayer and NEVER_ON_PLAYERS or NEVER_ON_ACTORS
    local kept = {}
    for _, e in ipairs(effects or {}) do
        local key = string.lower(tostring(e.id)):gsub('_', '')
        if not never[key] then kept[#kept + 1] = e end
    end
    return kept, toPlayer
end

function combat.onPuppetSpellHit(data)
    local function note(why) pcall(function() mp.set('spellFwd', why) end) end
    local effects = data.effects or {}
    if #effects == 0 then note('no-effects') return end
    if not spellFwdAllowed() then
        note('shed')
        -- Say so once per hundred, with the spell: a repeat like this is a bug upstream of here.
        if spellFwd.shed % 100 == 1 then
            print(string.format('[mp] spell hits forwarded faster than any cast: %s shed so far (last spell=%s)',
                tostring(spellFwd.shed), tostring(data.spellId or (effects[1] and effects[1].id))))
        end
        return
    end
    local beneficial = data.beneficial == true
    -- OT3-1063 (finding 263): THE EFFECTS THAT NEVER LAND STAY HOME. The server drops the WHOLE
    -- cast when one claimed effect is in its never-table for the target kind (combat.ts
    -- EFFECTS_NEVER_ON_*), and the owner would refuse them anyway (MP_CombatSpellHit, below).
    -- A friendly record with an Open or a Soultrap beside its heal (a custom spell, an
    -- enchantment) lost the heal too, under PvP on or off. Send only what can land.
    local kept, toPlayer = combat.landableEffects(effects, data.playerId ~= nil)
    if #kept == 0 then note('never') return end
    if #kept < #effects then
        effects = kept
        if not beneficial then
            beneficial = true
            for _, e in ipairs(effects) do if e.beneficial ~= true then beneficial = false end end
        end
    end
    local target
    if toPlayer then
        -- PvP off stops players HARMING each other; a heal on a friend is help, and must go
        -- through. The veto is per EFFECT (spelleffects.cpp words each hit): a record that
        -- heals and burns loses the burn and keeps the heal. The server routes on the
        -- whole-cast word (combat.ts spellHit), so what goes out is all-beneficial or nothing.
        -- ...unless duels are on: an accepted duel is consent with pvp off, and the server judges
        -- the hit (the pvp plugin). Finding 978: duels are on everywhere, so a spell that heals and
        -- burns went out as harm and was refused whole. Whom our player may hurt the server has told
        -- us (finding 977): anybody else gets the helpful half; pure harm is still the server's to judge.
        if not beneficial and not (deps.mayHurt and deps.mayHurt(data.playerId)) then
            local helps = {}
            for _, e in ipairs(effects) do if e.beneficial == true then helps[#helps + 1] = e end end
            local judged = deps.isPvpEnabled() or (deps.duelsEnabled and deps.duelsEnabled())
            if #helps == 0 and not judged then note('pvp-off') return end
            if #helps > 0 and (deps.mayHurt or not judged) then effects, beneficial = helps, true end
        end
        target = { playerId = data.playerId }
    elseif data.victim and data.victim:isValid() then
        local cellKey = deps.cellKeyOfObj(data.victim)
        if not cellKey then note('no-cell') return end
        for _, e in ipairs(effects) do
            if string.lower(tostring(e.id)) == 'charm' then
                -- The hit carries no duration (puppet.lua): the record's effect has it.
                local dur = tonumber(e.duration) or 0
                if dur <= 0 then pcall(function()
                    local fx = combat.recordEffectsOf(data.spellId)
                    local re = fx and (type(e.index) == 'number' and fx[e.index + 1] or nil)
                    if not re then for _, x in ipairs(fx or {}) do if string.lower(tostring(x.id)) == 'charm' then re = x break end end end
                    dur = re and tonumber(re.duration) or 0
                end) end
                combat.localCharm(data.victim, e.magnitude, dur, tostring(data.spellId) .. '|' .. tostring(e.index))
            end
        end
        local netId = deps.netIdOf and deps.netIdOf(data.victim)
        target = { ref = (not netId) and data.victim or nil, net = netId, cellKey = cellKey }
        local epoch = deps.epochOf(cellKey)
        if epoch then target.epoch = epoch end
    else
        note('no-victim')
        return
    end
    -- WHICH effects of the record hit. Without this a Self+Touch record cast at a friend gave
    -- them the caster's Fortify too (backlog 250). An effect with no index sends none, which
    -- the wire defines as the whole record.
    local indexes = {}
    for _, e in ipairs(effects) do
        if type(e.index) ~= 'number' then indexes = nil break end
        indexes[#indexes + 1] = e.index
    end
    note('sending')
    mp.sendEvent('CombatSpellHit', {
        target = target,
        effects = effects,
        -- The OWNER applies the spell record by id, so this must be the spell, not the effect.
        -- Without it MP_CombatSpellHit looks up nil and silently applies nothing. NET id: a
        -- spellmaker spell is a dynamic record with a different local id on every engine
        -- (backlog 251), like the drop path's item ids.
        spellId = worldmp.toNet(data.spellId or effects[1].id),
        casterId = deps.ownIdFn() or 0,
        beneficial = beneficial,
        indexes = indexes,
        -- A reflection landing on the caster's puppet must not be reflected AGAIN by the
        -- owner, or two Reflect-wearers volley one spell forever (backlog 254).
        ignoreReflect = data.ignoreReflect == true,
    })
end

-- Cosmetic: the player pressed use in the spell stance (player.lua). Field names are what
-- server/src/core/combat.ts cast() validates: spellId, casterId, kind.
function combat.onCast(data)
    local id = deps.ownIdFn()
    if not id or not data.spellId then return end
    -- NET id, like the hit's: the server pairs every spell hit with its cast (OT3-8), and a
    -- spellmaker spell has a different local id on every engine.
    local kind = data.kind == 'enchant' and 'enchant' or 'spell'
    mp.sendEvent('CombatCast', { spellId = worldmp.toNet(data.spellId), casterId = id, kind = kind })
end

-- --------------------------------------------------------------- inbound

-- Rebuild the engine's AttackInfo from the wire body. `weapon` is deliberately absent: the
-- wire carries a record id but the field wants a live GameObject, and it only affects
-- sound/skill flavour — armor, difficulty and damage are unaffected.
local function attackInfoFrom(data)
    local info = {
        damage = data.damage or {},
        strength = data.strength or 0,
        successful = data.successful ~= false,
        sourceType = data.sourceType or 'Unspecified',
    }
    if data.ammoId then info.ammo = data.ammoId end
    -- OT3-500: a border blow the server routed here from a non-canonical peer: it lands on this
    -- (canonical) avatar and is never sent on again (avatar.lua).
    if data.border == true then info.mpBorder = true end
    if data.hitPos then
        info.hitPos = util.vector3(data.hitPos.x, data.hitPos.y, data.hitPos.z)
    end
    -- Attribution: trust the SERVER-stamped attackerId, never a client-supplied one.
    -- Passing the attacker's local puppet lets the builtin pipeline do blood/sounds.
    if data.attackerId then
        local attacker = deps.puppetObjOf(data.attackerId)
        if attacker and attacker:isValid() then info.attacker = attacker end
    end
    return info
end

-- The victim object this client is responsible for, or nil if the message is not ours to
-- apply (defensive: the server already routes to the right owner).
local function resolveVictim(data)
    local target = data.target or {}
    if target.playerId then
        -- Phase 4B: on the SIM PEER a player victim is their AVATAR body -- the server
        -- routes PvP hits here whenever the victim is driving the input tier, because the
        -- victim's own stat assertions are ignored while the peer's bar reports are fresh
        -- (4A one-writer rule): damage applied on the victim's client would silently vanish.
        -- Applied to the avatar it lands once, and travels back as AvatarStatsBatch.
        if mp.isSystem() then
            local obj = deps.puppetObjOf(target.playerId)
            if not (obj and obj:isValid()) then return nil end
            -- Finding 1926: a player's corpse too (OT3-1163, below). The engine puts a spell on a body that is still
            -- falling: a friend's heal that came just after the death gave it health, the server took the death for
            -- over, and the body stayed down here after its owner had stood up. Reviving has its own way (downed.ts).
            local okD, dead = pcall(types.Actor.isDead, obj)
            if okD and dead then return nil, 'dead' end
            return obj
        end
        return target.playerId == deps.ownIdFn() and deps.playerFn() or nil
    end
    local obj = target.ref
    if target.net ~= nil and deps.objOfNet then obj = deps.objOfNet(target.net) end
    -- OT3-268: the server routed a hit from a viewer in a variant's phase to that variant.
    if data.vphase ~= nil then obj = variants.resolve({ ref = obj, vphase = data.vphase }) end
    -- OT3-607: never a DISABLED body on the peer. It is out of the scene: not in activeActors, so
    -- actors.lua streams nothing for it and never sees its death edge. The Hit still drove its
    -- health to 0 (s223: the Underworks rats a peer script had disabled), and the kill was
    -- silent -- no ActorDeath, no world.kill -- while every client went on striking the body
    -- it saw standing. The hit is dropped instead; the CombatHit line says why.
    if obj and mp.isSystem() then
        local okE, on = pcall(function() return obj.enabled end)
        if okE and on == false then return nil, 'disabled' end
        -- OT3-1163 (s1310 on fb7ea79e): NEVER A CORPSE. B's screen still showed a spawn A had
        -- killed, so B's relayed blows named it, and the peer resolved them on the body it knew
        -- was dead ("resolved=mudcrab hp=0 dead=true") and re-emitted the Hit all the same: the
        -- Lua Hit chain (I.Combat.onHit -> Creature::onHit) has no dead check (only the engine's
        -- own swing, Creature::hit, has "Can't hit dead actors"), so the corpse took the damage
        -- and the threat table a blow. A blow or a spell on a dead body is dropped here, before
        -- any of that runs.
        local okD, dead = pcall(types.Actor.isDead, obj)
        if okD and dead then return nil, 'dead' end
    end
    if obj and obj:isValid() and deps.isHolderOf(deps.cellKeyOfObj(obj)) then
        return obj
    end
    return nil
end

combat.handlers = {}

combat.handlers.MP_CombatHit = function(data)
    local victim, why = resolveVictim(data)
    if why then
        local t = data.target or {}
        print(string.format('[mp] CombatHit on peer: net=%s ref=%s cell=%s dropped: body %s (%s)',
            tostring(t.net), tostring(select(2, pcall(function() return t.ref and t.ref.recordId end))), tostring(t.cellKey), why,
            why == 'dead' and 'a corpse takes no blow' or 'out of the scene'))
        return
    end
    if mp.isSystem() then
        local t = data.target or {}
        -- hp and whether its scripts run (active): "resolved" alone could not tell a hit that
        -- landed from one sent to a body whose Hit handler never runs (s120, #145).
        -- OT3-278: the ref may be an original that is not loaded here (its variant stands in
        -- another cell): .recordId throws "Object is not available" -- never before the hit lands.
        local okh, hp = pcall(function() return types.Actor.stats.dynamic.health(victim).current end)
        local oka, active = pcall(function() return victim:isValid() and victim.cell ~= nil and types.Actor.isDead(victim) end)
        print(string.format('[mp] CombatHit on peer: net=%s ref=%s cell=%s resolved=%s hp=%s dead=%s obj=%s',
            tostring(t.net), tostring(select(2, pcall(function() return t.ref and t.ref.recordId end))), tostring(t.cellKey),
            victim and tostring(select(2, pcall(function() return victim.recordId end))) or 'NO', okh and tostring(hp) or '?',
            oka and tostring(active) or '?', victim and tostring(victim.id) or '-'))
    end
    if not victim then return end
    local info = attackInfoFrom(data)
    -- Re-emit the STOCK Hit event: scripts/omw/combat/interface.lua turns it into
    -- I.Combat.onHit, which runs the untouched armor/difficulty/sound chain exactly once.
    victim:sendEvent('Hit', info)
    -- LSER numbers arrive as doubles, so tostring() would render "40.0" — format as an
    -- integer so scenarios can compare against the value they sent.
    lastHitTaken = { health = (info.damage or {}).health or 0, by = data.attackerId }
    mp.set('lastHitTaken', string.format('%.0f', lastHitTaken.health))
end

-- The effect list a cast's SOURCE record applies: a spell, an enchantment, or an ITEM whose
-- enchantment it is. A scroll or a cast-when-used ring names the item as its source
-- (spellParams.getSourceSpellId), and activeSpells:add resolves REC_BOOK/ARMO/CLOT/WEAP
-- through the item's enchantment the same way (mwlua/magicbindings.cpp getNameAndMagicEffects)
-- -- so the id can be handed to add as-is; only the COUNT has to come from the enchantment.
-- Gating on spells.records alone made every scroll and every enchanted item land nothing on
-- a puppet or an NPC (backlog 251).
local function sourceEffects(id)
    local rec = core.magic.spells.records[id] or core.magic.enchantments.records[id]
    if rec then return rec.effects end
    for _, T in ipairs({ types.Book, types.Weapon, types.Armor, types.Clothing }) do
        local ok, item = pcall(function() return T and T.record(id) end)
        if ok and item and type(item.enchant) == 'string' and item.enchant ~= '' then
            local ench = core.magic.enchantments.records[item.enchant]
            if ench then return ench.effects end
        end
    end
    return nil
end

combat.recordEffectsOf = sourceEffects

-- OT3-1063 (finding 530): A SPELL WITHHELD FOR A FORK LANDS ONCE. The spell that starts a private
-- fight was refused on the shared original and then forgotten: the magicka, scroll or charge was
-- spent and the copy stood up at full health. It is held here instead, per victim and caster, and
-- lands on the copy when that is ready (combat.tickHeldSpells), or on the original when the server
-- says there is nothing to fork (MP_ActorForkResult, as OT3-808 does a blow). A capped or refused
-- fork drops it, as it drops the blow.
local HELD_SPELL_S, HELD_SPELL_MAX, SPELL_LAND_S = 10, 4, 60
local heldSpells = {} -- [victim id .. '|' .. player id] = { actor, playerId, { at, data } ... }
local spellLandFor = {} -- the same key -> until when that player's spells land on the original
local function heldKey(actor, playerId)
    return tostring(actor.id) .. '|' .. string.format('%.0f', tonumber(playerId) or 0)
end
local function holdSpell(victim, data)
    local k, now = heldKey(victim, data.attackerId), core.getRealTime()
    local h = heldSpells[k] or { actor = victim, playerId = tonumber(data.attackerId) }
    while h[1] and now - h[1].at > HELD_SPELL_S do table.remove(h, 1) end
    if #h < HELD_SPELL_MAX then h[#h + 1] = { at = now, data = data } end
    heldSpells[k] = h
end
local landSpell, hitOrFork -- below: applies a spell hit to `victim`; asks whether it forks first
local function landHeld(k, on)
    local h, now = heldSpells[k], core.getRealTime()
    heldSpells[k] = nil
    if not h then return end
    local okD, dead = pcall(types.Actor.isDead, on)
    if okD and dead then return end
    for _, s in ipairs(h) do
        if now - s.at <= HELD_SPELL_S then
            print(string.format('[mp] %s: the held spell %s from player %s lands on %s', tostring(on.recordId),
                tostring(s.data.spellId), tostring(h.playerId), on == h.actor and 'the original' or 'the copy'))
            landSpell(on, s.data)
        end
    end
end
-- OT3-3227: ONE BLOW KILLS. The copy of a private fight stood up with the withheld blow taken off its health, but
-- never below 1: whoever was strong enough to kill a peaceful person with one blow needed a second. A blow that
-- leaves less than 1 is held like the spell above: the copy stands up with 1, is given back the health the person had
-- and takes the blow at once, through the engine's own pipeline: armour, blood, the kill and its murder. Should the
-- blow be lost (no copy in time, a simulator that started again), 1 is what the person has left.
-- That it struck first (the assault, OnPCHitMe) the copy has been told by then (variants.lua forkFirstBlow).
-- Finding 3864: THE FIGHT HAS BEGUN ALREADY. Whoever's script says "struck by the player: fight" (Feruren Oran, King Helseth, Almalexia)
-- has their copy ordered a few milliseconds before the blow itself is asked about: the health it was to stand up with
-- came too late, and the blow was gone, one that kills too. So every blow that hurts is held until the answer: `forked`, and
-- it is in the copy's health (`wait` drops it); `already`, and it lands on the copy, on the health the copy has.
local heldBlow = {} -- heldKey -> { actor, playerId, attack, at, token, had, punch, wait }
local function landBlow(k, copy)
    local h = heldBlow[k]
    heldBlow[k] = nil
    local okD, dead = pcall(types.Actor.isDead, copy)
    if okD and dead then return end
    print(string.format('[mp] %s: the blow that opened the fight lands on the copy', tostring(copy.recordId)))
    h.attack.counted = true -- the engine counts it as no second assault (types/actor.cpp _onHit)
    pcall(function()
        if h.had and not h.punch then copy:sendEvent('mpSetStats', { hp = { c = h.had } }) end -- a punch took none (finding 2786)
        copy:sendEvent('Hit', h.attack)
    end)
end
-- Every frame on the peer (global.lua, after actors.tick stood the copies up).
function combat.tickHeldSpells(now)
    if next(heldSpells) == nil and next(heldBlow) == nil then return end
    for k, h in pairs(heldSpells) do
        local copy = variants.struckCopy and variants.struckCopy(h.actor, h.playerId, now)
        if copy then
            landHeld(k, copy)
        elseif not h[1] or core.getRealTime() - h[#h].at > HELD_SPELL_S then
            heldSpells[k] = nil
        end
    end
    for k, h in pairs(heldBlow) do -- after the spells: what the blade carries is on them as they fall (Soul Trap)
        local copy = not h.wait and variants.struckCopy and variants.struckCopy(h.actor, h.playerId, now)
        if copy then
            landBlow(k, copy)
        elseif core.getRealTime() - h.at > HELD_SPELL_S then
            heldBlow[k] = nil
        end
    end
end

combat.handlers.MP_CombatSpellHit = function(data)
    local victim, why = resolveVictim(data)
    if why then -- OT3-607 / OT3-1163: a disabled body or a corpse takes no spell either
        local t = data.target or {}
        print(string.format('[mp] CombatSpellHit on peer: spell=%s net=%s cell=%s dropped: body %s',
            tostring(data.spellId), tostring(t.net), tostring(t.cellKey), why))
        return
    end
    -- The peer's side of s59 (#432), like CombatHit's: whether the cast arrived, resolved,
    -- and what the victim's bar did. Nothing else says so, and 14 casts in #105 said nothing.
    if mp.isSystem() then
        local t = data.target or {}
        local okh, hp = pcall(function() return types.Actor.stats.dynamic.health(victim).current end)
        print(string.format('[mp] CombatSpellHit on peer: spell=%s net=%s ref=%s cell=%s resolved=%s hp=%s',
            tostring(data.spellId), tostring(t.net), tostring(select(2, pcall(function() return t.ref and t.ref.recordId end))), tostring(t.cellKey),
            victim and tostring(select(2, pcall(function() return victim.recordId end))) or 'NO', okh and tostring(hp) or '?'))
    end
    if victim then hitOrFork(victim, data) end
end

-- A player's spell reaches `victim`: it lands, or it waits for the private copy it asks for.
-- Finding 967: with the licence `open` (OT3-644) the fork rule below judges a story actor, as for a blow.
hitOrFork = function(victim, data)
    if not story.open and not combat.storyMayHurt(victim, data.attackerId) then
        print(string.format('[mp] story actor %s spared a spell from player %s', tostring(victim.recordId), tostring(data.attackerId)))
        return
    end
    -- OT3-269: a player's spell on an original that forks is withheld; the fight forks and the
    -- next cast from the attacker is routed to the variant by the server. This one is held and
    -- lands on the copy (finding 530).
    -- OT3-550: only a cast that harms is an attack: a heal or a cure lands on the shared actor,
    -- as vanilla starts no fight over a spell with no harmful effect.
    local held, spared = false, false
    if combat.castHarms(data) then held, spared = combat.forkGate(victim, data.attackerId, data.indirect) end
    if held then
        print(string.format('[mp] %s: spell from player %s withheld, %s', tostring(victim.recordId), tostring(data.attackerId),
            spared and 'a friend\'s companion' or 'fight forks'))
        if not spared then holdSpell(victim, data) end -- finding 530; one at a friend's companion is dropped
        return
    end
    landSpell(victim, data)
end

landSpell = function(victim, data)
    -- activeSpells:add wants INDEXES into the spell record's own effect list, while the wire
    -- carries rolled {id, magnitude, duration} triples. We therefore apply the record by the
    -- indexes the caster's engine says hit (all of them when it named none) and let the
    -- victim roll magnitudes locally — same spell, same duration semantics, magnitudes
    -- re-rolled within the record's range.
    local ok, err = pcall(function()
        local spellId = worldmp.toLocal(data.spellId)
        if data.strike then spellId = data.spellId end -- finding 532: this engine's own record id
        local effects = sourceEffects(spellId)
        if not effects then return end
        -- ZERO-BASED. activeSpells:add indexes the spell record's own effect list from 0
        -- (`Actor.activeSpells(self):add({id = 'chameleon', effects = { 0 }})` in the API docs),
        -- while Lua's own list is 1-based. Building 1..n threw
        -- `vector::_M_range_check: __n (which is 1) >= this->size() (which is 1)` on every
        -- single application — so even a forwarded spell hit applied nothing. Never caught
        -- because no client had ever sent a CombatSpellHit for this to receive.
        local indexes = {}
        if type(data.indexes) == 'table' and #data.indexes > 0 then
            for _, i in ipairs(data.indexes) do
                if type(i) == 'number' and i >= 0 and i < #effects then indexes[#indexes + 1] = i end
            end
        else
            for i = 1, #effects do indexes[i] = i - 1 end
        end
        -- A cast its sender calls beneficial crossed the PvP veto on that word alone. The record
        -- decides, not the word: its harmful effects do not land (OT3-8).
        if data.beneficial == true then
            local kept = {}
            for _, i in ipairs(indexes) do
                local e = effects[i + 1]
                local okH, harmful = pcall(function() return core.magic.effects.records[e.id].harmful end)
                if okH and harmful == false then kept[#kept + 1] = i end
            end
            indexes = kept
        end
        -- OT3-169: effects that never land through the relay, whatever the wire claimed
        -- (server/src/core/combat.ts EFFECTS_NEVER_ON_*, same table).
        local never = (data.target and data.target.playerId ~= nil) and NEVER_ON_PLAYERS or NEVER_ON_ACTORS
        local allowed = {}
        local others = data.target and data.target.playerId == nil and combat.anothers(victim, data.attackerId)
        for _, i in ipairs(indexes) do
            local e = effects[i + 1]
            local mindWhy = e and data.target and data.target.playerId == nil and (combat.mindRefusal(victim, data.attackerId, e.id)
                or combat.kindRefusal(victim, data.attackerId, e.id))
            if others and (combat.effectHarms(e) or (string.lower(tostring(e.id)) == 'dispel'
                and combat.friendlyLeaders(victim, data.attackerId) ~= 'party')) then
                -- Finding 962: the engine refuses the harmful ones too (spelleffects.cpp), and says nothing.
                -- Finding 965: a Dispel is not flagged harmful: a friend's lands (combat.ts FRIENDS_ONLY).
                print(string.format('[mp] %s: %s of %s from player %s withheld, another player\'s companion',
                    tostring(victim.recordId), tostring(e and e.id), tostring(spellId), tostring(data.attackerId)))
            elseif e and never[string.lower(tostring(e.id))] and not (data.strike and variants.isVariant(victim)) then
                -- (Finding 1891: a strike keeps these rules too. A private copy takes it whole, as the engine lands the next one.)
                print(string.format('[mp] spell %s: effect %s refused on this target', tostring(spellId), tostring(e.id)))
            elseif mindWhy then
                print(string.format('[mp] spell %s: mind effect %s from player %s refused on shared %s (%s)',
                    tostring(spellId), tostring(e.id), tostring(data.attackerId), tostring(victim.recordId), mindWhy))
            else
                allowed[#allowed + 1] = i
            end
        end
        indexes = allowed
        if #indexes == 0 then return end
        local casterObj = deps.puppetObjOf(data.attackerId)
        types.Actor.activeSpells(victim):add({
            id = spellId,
            effects = indexes,
            caster = casterObj,
            ignoreResistances = false,
            -- Already a reflection: the caster's copy bounced it once (backlog 254).
            ignoreReflect = data.ignoreReflect == true,
        })
        -- OT3-1063 (finding 264): an Absorb lands its caster's half on the AVATAR here; watch the
        -- target so the owner gets what the instance really holds (combat.absorbReport).
        for _, i in ipairs(indexes) do
            local e = effects[i + 1]
            local eid = e and string.lower(tostring(e.id))
            if eid and (reconcile.ABSORB_LEVEL[eid] or reconcile.ABSORB_DYN[eid]) then
                combat.noteAbsorbTarget(victim, data.attackerId, casterObj)
                break
            end
        end
    end)
    if not ok then print('[mp] combat: spell apply failed: ' .. tostring(err)) end
end

-- Finding 1767: SOMEBODY ELSE'S CAST NAMES WHAT IT CALLS. The creature is on its way from the simulator while the arms are still
-- up, and its files (4 to 14 MB) were first asked for by the frame that showed it. The page fetches them now, and keeps
-- them; any other spell names nothing (Scene::prefetchBodies). ?bodywait=0 drops it.
local function castAhead(spellId)
    if mp.prefetchBody and not mp.isSystem() and spellId then pcall(mp.prefetchBody, 'cast', spellId, {}) end
end

-- Cosmetic only: mirror the caster's animation on their puppet.
combat.handlers.MP_CombatCast = function(data)
    castAhead(worldmp.toLocal(data.spellId))
    local caster = data.casterId and deps.puppetObjOf(data.casterId)
    if caster and caster:isValid() then
        pcall(function() caster:sendEvent('MP_CastFx', { spellId = worldmp.toLocal(data.spellId), kind = data.kind }) end)
    end
end

-- OT3-517: ANOTHER PLAYER'S SHOT IN FLIGHT. Arrows, bolts, thrown weapons and spell bolts used
-- to be invisible on everyone else's screen: the puppet drew the bow and nothing flew. The engine
-- notes each launch of OUR player (projectilemanager.cpp); this drains them and sends
-- CombatProjectile (server/src/core/combat.ts projectile(): interest-scoped, rate-limited,
-- bounded). A viewer flies a COSMETIC copy from our puppet: ProjectileManager drops it on contact
-- without projectileHit or inflict, so it can never damage, apply an effect or wake OnPCHitMe.
-- The real hit is untouched (the peer's avatar / CombatSpellHit).
local LAUNCH_KINDS = { arrow = true, bolt = true, thrown = true, magic = true }
local LAUNCH_PER_SEC, LAUNCH_BURST = 4, 8 -- the server's bucket; sending past it only gets dropped
local MAX_LAUNCH_SPEED = 10000
local MAX_LAUNCH_ID = 64
local LAUNCH_FROM_RANGE = 1024 -- the shot leaves the shooter's hand: farther is not their shot
local launchOut = { tokens = LAUNCH_BURST, at = nil }
local launchIn = {} -- [fromId] = { tokens, at }: the same bucket per shooter, receiving side
local launchInCount = 0
local launchSent, launchFlown = 0, 0 -- page mirrors (projSent / projFlown) for the scenarios
local function takeToken(b, now)
    if b.at then b.tokens = math.min(LAUNCH_BURST, b.tokens + (now - b.at) * LAUNCH_PER_SEC) end
    b.at = now
    if b.tokens < 1 then return false end
    b.tokens = b.tokens - 1
    return true
end
local function finiteNum(v)
    return type(v) == 'number' and v == v and v > -math.huge and v < math.huge
end
local function wireVec(t)
    if type(t) ~= 'table' or not finiteNum(t.x) or not finiteNum(t.y) or not finiteNum(t.z) then return nil end
    return t
end

-- Our player's launches since the last frame -> CombatProjectile (global onUpdate, Joined).
function combat.pollLaunches(now)
    local okT, list = pcall(mp.takeProjectileLaunches)
    if not okT or type(list) ~= 'table' then return end
    -- Finding 537: on the sim peer these are its NPCs' and creatures' shots, each with its `actor`.
    if mp.isSystem() then
        for _, l in ipairs(list) do
            if l.actor and l.kind == 'cast' and type(l.id) == 'string' and l.id ~= '' and #l.id <= MAX_LAUNCH_ID then
                require('scripts.mp.actors').noteShot(l.actor, { spellId = worldmp.toNet(l.id) }, 'ActorCast') -- finding 538
            elseif l.actor and LAUNCH_KINDS[l.kind] and type(l.id) == 'string' and l.id ~= '' and #l.id <= MAX_LAUNCH_ID
                and finiteNum(l.speed) then
                require('scripts.mp.actors').noteShot(l.actor, {
                    kind = l.kind,
                    from = { x = l.x, y = l.y, z = l.z },
                    dir = { x = l.dx, y = l.dy, z = l.dz },
                    speed = math.max(0, math.min(MAX_LAUNCH_SPEED, l.speed)),
                    spellId = l.kind == 'magic' and worldmp.toNet(l.id) or nil,
                    recordId = l.kind ~= 'magic' and worldmp.toNet(l.id) or nil,
                })
            end
        end
        return
    end
    local id = deps and deps.ownIdFn()
    if not id then return end
    for _, l in ipairs(list) do
        if LAUNCH_KINDS[l.kind] and type(l.id) == 'string' and l.id ~= '' and finiteNum(l.speed)
            and takeToken(launchOut, now) then
            local body = {
                kind = l.kind,
                from = { x = l.x, y = l.y, z = l.z },
                dir = { x = l.dx, y = l.dy, z = l.dz },
                speed = math.max(0, math.min(MAX_LAUNCH_SPEED, l.speed)),
                casterId = id,
            }
            -- NET id, like a cast's: a spellmaker spell or a custom weapon has a different local
            -- id on every engine.
            if l.kind == 'magic' then body.spellId = worldmp.toNet(l.id) else body.recordId = worldmp.toNet(l.id) end
            mp.sendEvent('CombatProjectile', body)
            launchSent = launchSent + 1
            pcall(mp.set, 'projSent', tostring(launchSent))
        end
    end
end

-- Fly the shot `data` describes from `caster`'s copy here, for the eye only. `key` names the
-- shooter for the rate. Everything is checked again here; the engine binding checks it a third time.
local function flyShot(data, caster, key)
    local from, dir = wireVec(data.from), wireVec(data.dir)
    local speed = data.speed
    local netId = data.recordId
    if data.kind == 'magic' then netId = data.spellId end -- not `and/or`: a nil spellId must not fall back
    if not from or not dir or not finiteNum(speed) or speed < 0 or speed > MAX_LAUNCH_SPEED
        or type(netId) ~= 'string' or netId == '' or #netId > MAX_LAUNCH_ID then
        return
    end
    if not caster then return end
    local okV, valid = pcall(function() return caster:isValid() end)
    if not okV or not valid then return end
    local okP, p = pcall(function() return caster.position end)
    if okP and p then
        local ddx, ddy, ddz = from.x - p.x, from.y - p.y, from.z - p.z
        if ddx * ddx + ddy * ddy + ddz * ddz > LAUNCH_FROM_RANGE * LAUNCH_FROM_RANGE then return end
    end
    if not launchIn[key] then
        launchInCount = launchInCount + 1
        if launchInCount > 256 then launchIn, launchInCount = {}, 1 end -- ids come and go; keep it bounded
        launchIn[key] = { tokens = LAUNCH_BURST, at = nil }
    end
    if not takeToken(launchIn[key], core.getRealTime()) then return end
    local ok, err = pcall(mp.launchCosmeticProjectile, caster, data.kind, worldmp.toLocal(netId),
        from.x, from.y, from.z, dir.x, dir.y, dir.z, speed)
    if not ok then print('[mp] combat: cosmetic projectile failed: ' .. tostring(err)) return end
    if err == true then
        launchFlown = launchFlown + 1
        pcall(mp.set, 'projFlown', tostring(launchFlown))
        pcall(mp.set, 'projFlownLast', data.kind .. ':' .. netId .. ':' .. key)
    end
end

-- A friend's shot: from THEIR puppet, found by the server's fromId (never the body's casterId).
combat.handlers.MP_CombatProjectile = function(data)
    if type(data) ~= 'table' or not LAUNCH_KINDS[data.kind] or mp.isSystem() then return end
    local fromId = tonumber(data.fromId)
    if not fromId then return end
    flyShot(data, deps and deps.puppetObjOf(fromId), string.format('%.0f', fromId))
end

-- OT3-3667: WHAT SHOWED ON A BODY HERE (mwmp/bodyflash.hpp), said to the pages of whoever sees it: ActorFlash for an NPC's or
-- a creature's body (a private copy's to its phase alone), AvatarFlash for a player's. `by`: the player who cast or struck;
-- `own`: their page drew it as they cast, the server leaves them out; `k`: 'strike' of a blade, 'catch' of a soul, 'absorb', 'reflect'
-- and 'back' (thrown back, it lands on its caster), nothing of a spell.
-- The engine's notes are emptied every frame, and only the simulator has any.
function combat.pollFlashes()
    if not mp.isSystem() then return end
    if not mp.takeBodyFlashes then return end -- an older engine
    for _, f in ipairs(mp.takeBodyFlashes()) do
        pcall(function()
            if not (f.body and f.body:isValid()) then return end
            local by = f.by and f.by:isValid() and deps.avatarIdOf(f.by) or nil
            local msg = { fx = #f.fx > 0 and f.fx or nil, k = f.k, by = by, own = by and f.drawn or nil }
            local at = f.body.position -- the server's, for who stands near; it goes no further
            msg.x, msg.y, msg.z = math.floor(at.x), math.floor(at.y), math.floor(at.z)
            local pid = deps.avatarIdOf(f.body)
            if pid == nil then
                require('scripts.mp.actors').noteShot(f.body, msg, 'ActorFlash')
            else
                msg.pid = pid
                mp.sendEvent('AvatarFlash', msg)
            end
        end)
    end
end

-- ...and on a page: the body it names shows it (puppet.lua MP_BodyFlash). One that comes late (this page was hidden, the line
-- stood still) is not shown at all.
combat.FLASH_LATE_MS = 1000
local function showFlash(data, bodyOf)
    if mp.isSystem() or type(data) ~= 'table' then return end
    local now = mp.serverClock and mp.serverClock() or -1
    if type(data.t) == 'number' and now > 0 and now - data.t > combat.FLASH_LATE_MS then return end
    local obj = bodyOf()
    if obj and obj:isValid() and data.k == 'catch' then
        -- OT3-3668: a soul goes into the gem: the light and the sound stand where the creature fell, as actors.cpp soulTrap has them.
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        print('[mp] OT3-3667 light catch on ' .. tostring(obj.recordId)) -- s2449
        -- @testhook end
        pcall(function() core.sound.playSound3d('conjuration hit', obj) end)
        pcall(function()
            local static = types.Static.record('VFX_Soul_Trap')
            if static then require('openmw.world').vfx.spawn(static.model, obj.position) end
        end)
    elseif obj and obj:isValid() then pcall(function() obj:sendEvent('MP_BodyFlash', { fx = data.fx, k = data.k }) end) end
end
combat.handlers.MP_ActorFlash = function(data)
    showFlash(data, function() return require('scripts.mp.actors').actorOf(data) end)
end
combat.handlers.MP_PlayerFlash = function(data)
    showFlash(data, function()
        if data.pid ~= deps.ownIdFn() then return deps.puppetObjOf(data.pid) end
        return deps.playerFn() -- OT3-3607: our own body takes a spell in or throws it back, or gets its own one back
    end)
end

-- OT3-1063 (finding 537): AN ENEMY'S SHOT. NPCs and creatures shoot and cast on the sim peer, whose
-- engine alone flew the arrow or the fireball: on every player's screen the bow was drawn, nothing
-- flew, and the hit came from nowhere. The hit stays the peer's; this is what it looks like.
combat.handlers.MP_ActorProjectile = function(data)
    if type(data) ~= 'table' or not LAUNCH_KINDS[data.kind] or mp.isSystem() then return end
    local actorsMod = require('scripts.mp.actors')
    local obj = actorsMod.actorOf(data)
    if not (obj and actorsMod.isPuppetedActor(obj)) then return end
    flyShot(data, obj, 'a' .. tostring(obj.id))
end

-- Finding 538: an NPC or creature starts a spell on the sim peer: its gesture, cast sound and glow,
-- as a friend's (MP_CombatCast). Its pose carries only the use bit, which does not name the spell.
combat.handlers.MP_ActorCast = function(data)
    if type(data) ~= 'table' or type(data.spellId) ~= 'string' or data.spellId == '' or mp.isSystem() then return end
    local actorsMod = require('scripts.mp.actors')
    local obj = actorsMod.actorOf(data)
    if not (obj and actorsMod.isPuppetedActor(obj)) then return end
    castAhead(worldmp.toLocal(data.spellId))
    pcall(function() obj:sendEvent('MP_CastFx', { spellId = worldmp.toLocal(data.spellId), kind = 'spell' }) end)
end

-- OT3-164. Server truth every 2 s; the avatar map rides it to companion.lua's melee veto.
-- OT3-278: ONE KEY FOR A PLAYER ID ON BOTH INTERPRETERS. tostring(5.0) is "5.0" under Lua 5.4
-- and "5" under LuaJIT, and the licence's own keys are the JSON object's ("5"): '%.0f' is "5"
-- on both, whatever the id arrived as.
local function pidKey(x)
    local n = tonumber(x)
    return n and string.format('%.0f', n) or tostring(x)
end
combat.handlers.MP_StoryLicense = function(data)
    local function set(ids)
        local s = {}
        for _, id in ipairs(ids or {}) do s[string.lower(tostring(id))] = true end
        return s
    end
    local byPlayer, byAvatar = {}, {}
    for pid, ids in pairs(data.players or {}) do
        byPlayer[pidKey(pid)] = set(ids)
        local obj = deps and deps.puppetObjOf(tonumber(pid))
        if obj then byAvatar[obj.id] = byPlayer[pidKey(pid)] end
    end
    -- OT3-644: `open` = an unlicensed blow on a story actor forks into the attacker's world
    -- (the fight and the death are theirs alone) instead of being spared (forkrule.decide).
    story = { actors = set(data.actors), byPlayer = byPlayer, open = data.open == true }
    local section = require('openmw.storage').globalSection('mpStory')
    section:set('actors', story.actors)
    section:set('byAvatar', byAvatar)
    section:set('open', story.open)
end

-- OT3-164: every player avatar body on this peer, licensed or not yet mapped, so the melee veto
-- (companion.lua) can tell a player's avatar from an NPC attacker. Kept by global.lua's puppet
-- spawn/despawn; a body spawned since the last StoryLicense is in here before it is in byAvatar.
-- OT3-269: the value is the body's player id (true when the caller did not say).
local avatarBodies = {}
function combat.avatarPlayerOf(obj)
    local ok, id = pcall(function() return obj.id end)
    local v = ok and avatarBodies[id] or nil
    return type(v) == 'number' and v or nil
end
function combat.noteAvatarBody(obj, on, playerId)
    if not mp.isSystem() then return end
    avatarBodies[obj.id] = on and (tonumber(playerId) or true) or nil
    pcall(function() require('openmw.storage').globalSection('mpStory'):set('avatars', avatarBodies) end)
end

-- A player's spell on a story actor lands only with a licence for it. A non-player source (no
-- attackerId) is allowed; a PLAYER the licence does not map yet (just joined, before the next
-- push) is refused: the rule defaults closed for players.
function combat.storyMayHurt(victim, attackerId)
    local rid = victim.recordId and string.lower(victim.recordId)
    if not (rid and story.actors[rid]) then return true end
    if attackerId == nil then return true end
    local lic = story.byPlayer[pidKey(attackerId)]
    return lic ~= nil and lic[rid] == true
end

-- OT3-269: ASK FOR THE FORK. One request per (actor, player) per FORK_RESEND_S: the server
-- answers by retagging (the avatar meets only the variant from then on) or, with no phase slot
-- free, by telling the player; a swing in between is withheld like the first.
local FORK_RESEND_S = 1.5
local forkSent, forkSentN = {}, 0
-- OT3-808: A REFUSED FORK LANDS THE BLOW. A request for a withheld melee blow carries a `token`;
-- the server answers it (ActorForkResult {token, land}). `land` = the server will not fork this
-- actor for this player (fork.ts forkLandsBlow: no per-character copy to make, e.g. their own quest
-- brought it in, an `enabled` fact), so the blow belongs on the actor the peer holds: the victim's
-- companion.lua is told (mpForkLand) and replays the blows it held back, natively, and lets the
-- player's next blows through. Any other answer (forked, or capped: the player is told and the
-- shared original stays untouched) drops the token. No answer (a lost connection) lands nothing.
local forkTokens, forkTokenN, forkTokenCount = {}, 0, 0
-- OT3-553: `allyOf` = the victim this actor sides with: it joins that fork (never starts one).
-- OT3-808: `attacker` (a withheld melee blow's avatar body) asks for an answer (the token).
-- Finding 1615: `fought` = the actor was fighting already when it was struck, by the player ('self') or by a
-- creature of theirs ('creature', finding 1616; also their elemental shield and Reflect, 1617). Vanilla (canCommitCrimeAgainst) calls
-- that no assault; the copy stands up fresh, fighting nobody, and the replayed blow was one: a bounty, and out of the
-- guild, for striking back at a member who had attacked first.
function combat.requestFork(actor, playerId, hp, allyOf, attacker, fought)
    if not mp.isSystem() or not (actor and playerId) then return false end
    local okv, valid = pcall(function() return actor:isValid() end)
    if not (okv and valid) then return false end
    local now = core.getRealTime()
    local k = tostring(actor.id) .. '|' .. tostring(playerId)
    if forkSent[k] and now - forkSent[k] < FORK_RESEND_S then return false end
    if forkSentN > 256 then forkSent, forkSentN = {}, 0 end
    if not forkSent[k] then forkSentN = forkSentN + 1 end
    forkSent[k] = now
    local cellKey = deps and deps.cellKeyOfObj(actor)
    if not cellKey or not deps.isHolderOf(cellKey) then return false end
    local token = nil
    if attacker ~= nil and allyOf == nil then
        if forkTokenCount > 256 then forkTokens, forkTokenCount = {}, 0 end
        forkTokenN, forkTokenCount = forkTokenN + 1, forkTokenCount + 1
        token = forkTokenN
        forkTokens[token] = { actor = actor, attacker = attacker, playerId = playerId }
    end
    if not fought and allyOf == nil then -- a spell's: the engine knows it now, the actor's own script says it once a second
        local okE, yes = false, nil
        if mp.foughtAlready then okE, yes = pcall(mp.foughtAlready, actor, attacker) end
        if not okE then
            local okA, acts = pcall(require, 'scripts.mp.actors')
            yes = okA and acts.inCombat ~= nil and acts.inCombat(actor)
        end
        if yes == true then fought = 'self' end
    end
    mp.sendEvent('ActorForkRequest', { cellKey = cellKey, epoch = deps.epochOf and deps.epochOf(cellKey) or 0,
        ref = actor, recordId = actor.recordId, playerId = playerId, hp = hp, allyOf = allyOf, token = token, fought = fought })
    return true
end

-- OT3-808: the server's answer to a withheld blow's fork request (see requestFork).
combat.handlers.MP_ActorForkResult = function(data)
    if not mp.isSystem() or type(data) ~= 'table' then return end
    local t = forkTokens[tonumber(data.token) or -1]
    if not t then return end
    forkTokens[tonumber(data.token)] = nil
    forkTokenCount = math.max(0, forkTokenCount - 1)
    local k = heldKey(t.actor, t.playerId)
    local b = heldBlow[k]
    if b and b.token == tonumber(data.token) then -- OT3-3227: by the request it came with
        if data.why == 'already' then b.had, b.punch, b.wait = nil, nil, nil -- finding 3864
        elseif data.why ~= 'forked' or b.wait then heldBlow[k] = nil end
    end
    if data.land ~= true then
        -- Finding 530: granted (`forked`, or `already` standing): the held spell waits for the
        -- copy. Anything else (capped, unlicensed, refused) drops it, as it drops the blow.
        if data.why ~= 'forked' and data.why ~= 'already' then heldSpells[k] = nil end
        return
    end
    local okv, valid = pcall(function() return t.actor:isValid() end)
    if not (okv and valid) then heldSpells[k] = nil; return end
    print(string.format('[mp] fork refused for %s: the held blow lands (%s)', tostring(t.actor.recordId), tostring(data.why)))
    pcall(function() t.actor:sendEvent('mpForkLand', { attacker = t.attacker }) end)
    if next(spellLandFor) ~= nil then
        local now = core.getRealTime()
        for key, till in pairs(spellLandFor) do if till <= now then spellLandFor[key] = nil end end
    end
    spellLandFor[k] = core.getRealTime() + SPELL_LAND_S
    landHeld(k, t.actor)
end

-- OT3-553: THE VICTIM'S FRIENDS COME TO ITS AID. Vanilla actorAttacked pulls every actor siding
-- with the victim (MechanicsManager getActorsSidingWith: whoever follows or escorts it, and whom
-- it follows) into the fight. A fork copies only the victim, so its friends, following the
-- ORIGINAL out of the attacker's phase, never joined. Who follows whom is only readable from the
-- actor's own script (companion.lua), so every actor near the victim is asked (mpForkSider) and
-- the ones that side with it answer (mpForkSiderYes -> onForkSider); the NPCs the victim itself
-- follows come with the hit (`leaders`). Each that would fork on a blow of this player (forkrule
-- siderJoins: content, alive, peaceful or a licensed story actor) joins the fork.
local SIDER_RANGE = 7168 -- the engine's default actors processing range
local function nearVictim(a, victim)
    local ok, near = pcall(function()
        local same = a.cell == victim.cell or (a.cell.isExterior and victim.cell.isExterior)
        return same and (a.position - victim.position):length() <= SIDER_RANGE
    end)
    return ok and near == true
end
function combat.askSiders(victim, playerId, leaders)
    if not mp.isSystem() or not (victim and playerId) then return 0 end
    local n = 0
    local okW, world = pcall(require, 'openmw.world')
    for _, a in ipairs(okW and world.activeActors or {}) do
        local okI, aid = pcall(function() return a.id end)
        local okV, vid = pcall(function() return victim.id end)
        if okI and okV and aid ~= vid and not avatarBodies[aid] and not variants.isVariant(a) and nearVictim(a, victim) then
            local okD, dead = pcall(function() return types.Actor.isDead(a) end)
            if not (okD and dead) then
                n = n + 1
                pcall(function() a:sendEvent('mpForkSider', { victim = victim, playerId = playerId }) end)
            end
        end
    end
    for _, l in ipairs(type(leaders) == 'table' and leaders or {}) do
        combat.onForkSider({ actor = l, victim = victim, playerId = playerId })
    end
    return n
end
function combat.onForkSider(data)
    if not mp.isSystem() or type(data) ~= 'table' or not data.actor or not data.victim then return false end
    local pid = tonumber(data.playerId)
    local a = data.actor
    local okI, aid = pcall(function() return a.id end)
    if not (pid and okI) or avatarBodies[aid] or variants.isVariant(a) then return false end
    local okr, rid = pcall(function() return string.lower(a.recordId) end)
    if not okr then return false end
    local lic = story.byPlayer[pidKey(pid)]
    local info = forkrule.actorInfo(a, types)
    info.story = story.actors[rid] == true
    info.licensed = lic ~= nil and lic[rid] == true
    info.open = story.open == true -- OT3-644
    if not forkrule.siderJoins(info) then return false end
    local hp = nil
    pcall(function()
        local h = types.Actor.stats.dynamic.health(a)
        hp = { c = math.max(1, math.floor(h.current + 0.5)), b = math.max(1, math.floor(h.base + 0.5)) }
    end)
    return combat.requestFork(a, pid, hp, data.victim)
end

-- A melee blow companion.lua withheld (mpForkHit). hp = the original's health minus the blow: the
-- variant starts wounded. A blow that would kill lands on the variant (OT3-3227, above).
function combat.onForkHit(data)
    if not mp.isSystem() or type(data) ~= 'table' or not data.actor or not data.attacker then return end
    local okp, pid = pcall(function() return avatarBodies[data.attacker.id] end)
    local body = data.attacker
    if okp and pid == nil and type(data.player) == 'number' then -- finding 1616: a creature of this player struck
        pid, body = data.player, deps and deps.puppetObjOf and deps.puppetObjOf(data.player) or nil
    end
    if not (okp and type(pid) == 'number' and body) then return end
    local hp, had, punch = nil, nil, nil -- had: a blow that lands on the copy itself (it kills, or is a punch), and the health it struck
    pcall(function()
        local h = types.Actor.stats.dynamic.health(data.actor)
        local c = h.current
        if data.successful and type(data.damage) == 'number' and data.damage > 0 then
            if c - data.damage < 1 and type(data.attack) == 'table' then had = c end -- below 1 is dead (CreatureStats::setHealth)
            c = c - data.damage
        elseif data.successful and type(data.attack) == 'table' and type(data.attack.damage) == 'table'
            and (tonumber(data.attack.damage.fatigue) or 0) > 0 then
            had, punch = c, true -- finding 2786: a punch takes breath, not health: it lands on the copy too, or it was struck for nothing
        end
        hp = { c = math.max(1, math.floor(c + 0.5)), b = math.max(1, math.floor(h.base + 0.5)) }
    end)
    if not combat.requestFork(data.actor, pid, hp, nil, body, data.fought) then return end
    local k, now = heldKey(data.actor, pid), core.getRealTime()
    -- Finding 2905: WHERE THE BLOW THAT OPENED THE FIGHT STRUCK. The copy stands up with it taken off its health, so its
    -- first report says "wounded", and nobody knew where: it was heard and did not bleed. One that kills lands on the copy itself.
    if variants.openedAt and data.successful and not had and type(data.at) == 'table' and (tonumber(data.damage) or 0) > 0 then
        variants.openedAt(data.actor, pid, data.at, now)
    end
    local wait = not had and data.successful and type(data.attack) == 'table' and (tonumber(data.damage) or 0) > 0 or nil -- finding 3864
    if (had or wait) and not (heldBlow[k] and now - heldBlow[k].at <= HELD_SPELL_S) then -- the first one opens the fight
        heldBlow[k] = { actor = data.actor, playerId = pid, attack = data.attack, at = now, token = forkTokenN, had = had, punch = punch, wait = wait }
    end
    combat.askSiders(data.actor, pid, data.leaders) -- OT3-553, OT3-808
end

function combat.effectHarms(e) -- an effect nobody can read counts as harm
    local okH, harmful = pcall(function() return core.magic.effects.records[e.id].harmful end)
    return not okH or harmful ~= false
end

-- OT3-550: does this cast carry a harmful effect that would land (the record decides, as the
-- beneficial filter in MP_CombatSpellHit does)? `effects` = the record's effect list (default:
-- looked up by the spell id). A cast its sender calls beneficial lands only its harmless effects;
-- an effect whose record cannot be read counts as harmful (the fork stays the safe side).
function combat.castHarms(data, effects)
    if type(data) ~= 'table' or data.beneficial == true then return false end
    effects = effects or sourceEffects(data.strike and data.spellId or worldmp.toLocal(data.spellId))
    if type(effects) ~= 'table' then return true end
    local picked = {}
    if type(data.indexes) == 'table' and #data.indexes > 0 then
        for _, i in ipairs(data.indexes) do
            if type(i) == 'number' and effects[i + 1] then picked[#picked + 1] = effects[i + 1] end
        end
    else
        for _, e in ipairs(effects) do picked[#picked + 1] = e end
    end
    for _, e in ipairs(picked) do
        if combat.effectHarms(e) then return true end
    end
    return false
end

-- OT3-1063 (finding 018): A SPELL ON A FOLLOWER OF THE CASTER OR OF A MEMBER OF THE CASTER'S
-- PARTY is a friendly hit, as a blow is (companion.lua; the spell's native landing runs the engine's
-- friendlyHit, spelleffects.cpp onHit). The fork verdict asked only about forks, so even the
-- leader's own Fire Bite on its companion forked it. 'leader' / 'party' / nil (forkrule.friendlyBy):
-- the leaders are the players the peer's follower registry (actors.followersOf) lists the victim
-- under, among the caster and the caster's party.
function combat.friendlyLeaders(victim, attackerId)
    local a = tonumber(attackerId)
    local okA, actorsMod = pcall(require, 'scripts.mp.actors')
    if a == nil or not (okA and actorsMod and actorsMod.followersOf) then return nil end
    local okV, vid = pcall(function() return victim.id end)
    if not (okV and vid) then return nil end
    -- getCopy, not get: a read-only storage table is userdata here, and pairs() below needs a table.
    local okP, parties = pcall(function() return forkrule.partiesFrom(require('openmw.storage').globalSection('mpStory')) end)
    parties = okP and type(parties) == 'table' and parties or {}
    local candidates = { a }
    local mine = parties[string.format('%.0f', a)]
    if mine ~= nil then
        for pid, party in pairs(parties) do
            if party == mine and tonumber(pid) ~= a then candidates[#candidates + 1] = tonumber(pid) end
        end
    end
    local leaders = {}
    for _, pid in ipairs(candidates) do
        local list = actorsMod.followersOf(pid)
        if next(list) == nil then list = actorsMod.followersOf(tostring(pid)) end
        for _, f in pairs(list) do
            local okF, fid = pcall(function() return f.obj and f.obj.id end)
            if okF and fid == vid then leaders[#leaders + 1] = pid end
        end
    end
    return forkrule.friendlyBy(leaders, a, parties)
end
local spellFriendly, spellFriendlyN = {}, 0 -- "spell|strike|<victim id>|<player id>" -> friendly ones so far

-- What forkrule.decide needs to know about a blow or a spell of `attackerId` on `victim`.
local function forkInfo(victim, attackerId)
    local okr, rid = pcall(function() return string.lower(victim.recordId) end)
    if not okr then return nil end
    local lic = story.byPlayer[pidKey(attackerId)]
    local info = forkrule.actorInfo(victim, types) -- OT3-270: content, Respawn flag, Fight
    info.story = story.actors[rid] == true
    info.licensed = lic ~= nil and lic[rid] == true
    info.open = story.open == true -- OT3-644
    return info
end

-- OT3-1063 (finding 018): one more friendly spell or enchanted strike of `attackerId` on a follower of
-- theirs or of their party's: the count and the side the verdict needs. Strikes count apart from spells, as
-- the victim counts blows (companion.lua friendlyHits): a strike never forks before its own blow does.
local function noteFriendly(info, victim, attackerId, what)
    local by = combat.friendlyLeaders(victim, attackerId)
    if by == nil then return end
    local body = deps.puppetObjOf and deps.puppetObjOf(attackerId)
    info.party = by == 'party' and not (mp.sidesMayFight and body and mp.sidesMayFight(victim, body)) -- not in a duel
    info.follower, info.friendlyHits = true, 1
    -- Finding 968: while it fights somebody (and not the caster) all is forgiven, as companion.lua does.
    local okA, acts = pcall(require, 'scripts.mp.actors')
    if (by == 'leader' or info.party) and okA and acts.inCombat and acts.inCombat(victim)
        and tostring(acts.combatFoeOf(victim)) ~= tostring(attackerId) then return end
    local key = what .. '|' .. tostring(victim.id) .. '|' .. string.format('%.0f', tonumber(attackerId) or 0)
    if spellFriendly[key] == nil then
        if spellFriendlyN >= 512 then spellFriendly, spellFriendlyN = {}, 0 end
        spellFriendlyN = spellFriendlyN + 1
    end
    spellFriendly[key] = (spellFriendly[key] or 0) + 1
    info.friendlyHits = spellFriendly[key]
end
-- Finding 968: a fight of `victim` began or ended (global.lua mpActorCombat): the old ones are forgotten.
function combat.forgetFriendly(victim)
    if next(spellFriendly) == nil or victim == nil then return end
    local mid = '|' .. tostring(victim.id) .. '|'
    for key in pairs(spellFriendly) do
        if key:find(mid, 1, true) then spellFriendly[key] = nil; spellFriendlyN = spellFriendlyN - 1 end
    end
end

-- OT3-1063 (finding 532): A WEAPON'S ENCHANTMENT GOES WHERE ITS BLOW WENT. An avatar's on-strike
-- enchantment on an actor whose blow may be withheld for a fork (mwmp/strikehold.hpp) is recorded by
-- the engine instead of landing (avatars.lua heldStrikeTick). The verdict is the blow's own
-- (forkrule.lua, companion.lua): `fork` -> held for the copy like a spell (finding 530); `spare` ->
-- nothing, as the blow does nothing; otherwise the blow landed here and so does the enchantment.
-- The blow asks for the fork, with its damage; this never does. On a follower of the striker or of
-- the striker's party the first three are friendly hits and land; a later one goes the way of the
-- blow (finding 673: withheld from a friend, held for the copy of the leader's own fork).
-- `splash` (finding 966): the victim only stood in the blast of an enchantment with an area. No blow
-- touched it, so none asks for its fork: the blast is an area spell of the player's.
-- `indirect`: not by the player's own hand, so no assault of theirs (finding 1616). Without an item (finding 1617) their
-- elemental shield or Reflect turned on him: nothing is left to land, it only asks for the private fight.
function combat.onHeldStrike(playerId, victim, item, indexes, splash, indirect)
    local okv, valid = pcall(function() return victim:isValid() end)
    if not (okv and valid) or type(item) ~= 'string' then return end
    if item == '' then
        if story.open or combat.storyMayHurt(victim, playerId) then combat.forkGate(victim, playerId, true) end
        return
    end
    local data = { attackerId = playerId, spellId = item, indexes = indexes, strike = true, target = {}, indirect = indirect }
    if splash then hitOrFork(victim, data); return end
    local info = forkInfo(victim, playerId)
    if not info then return end
    noteFriendly(info, victim, playerId, 'strike')
    local verdict = forkrule.decide(info)
    local till = spellLandFor[heldKey(victim, playerId)]
    if verdict == 'fork' and not (till and till > core.getRealTime()) then
        holdSpell(victim, data)
    elseif verdict ~= 'spare' then
        landSpell(victim, data)
    end
end

-- A player's spell on `victim`: true = withheld because the fight forks (the request is sent), or
-- (finding 525: true, true) because it is a friend's 4th or later on a party member's companion.
function combat.forkGate(victim, attackerId, indirect)
    if attackerId == nil or variants.isVariant(victim) then return false end
    local info = forkInfo(victim, attackerId)
    if not info then return false end
    noteFriendly(info, victim, attackerId, 'spell')
    local verdict = forkrule.decide(info)
    if verdict == 'spare' and info.party then return true, true end
    if verdict ~= 'fork' then return false end
    local till = spellLandFor[heldKey(victim, attackerId)]
    if till and till > core.getRealTime() then return false end -- finding 530: refused a moment ago, it lands here
    -- With the caster's body, so the server answers (OT3-808's token): a refused fork must not eat
    -- the spell, nor every one after it.
    local body = deps and deps.puppetObjOf and deps.puppetObjOf(attackerId) or nil
    if combat.requestFork(victim, tonumber(attackerId), nil, nil, body, indirect and 'creature' or nil) then combat.askSiders(victim, tonumber(attackerId)) end -- OT3-553
    return true
end

-- OT3-787: A STORY SCRIPT'S SETFIGHT ON THE SHARED ORIGINAL IS THE TRIGGERING PLAYER'S FIGHT. With
-- script classes off the peer runs a story actor's own script too, on its one shared copy: Sotha_Alma
-- (Tribunal, Almalexia in the Dome of Sotha Sil) ends her speech with `setfight 100`, and the shared
-- Almalexia then fought every avatar in reach. s718 on cd895b59: she killed A, then B (a bystander
-- with no quest) 23 s later, and the peer's copy turned hostile before A's own client reached 70. A
-- story actor (the server's StoryLicense list) that was peaceful (Fight below HOSTILE_FIGHT) when
-- first seen and is now hostile, on its shared original (a content ref no phase holds apart: an
-- untagged ref), is put back to its Fight and out of combat, and the fight is asked as a fork for
-- the player whose avatar stands nearest it (the one the script's "Player" means on the peer,
-- MWMechanics::nearestAvatarTo): a script-ordered fork (no blow, OT3-358), in that player's world
-- only. A copy their phase already holds apart (tagged), the variant itself (no content file) and a
-- hostile-by-default story actor are left alone (the last forks on a blow, OT3-269).
local STORY_FIGHT_POLL_S = 0.5
local STORY_FIGHT_RANGE = 8192
local storyFightAt = -1
local storyCalm, storyCalmN = {}, 0 -- obj.id -> the Fight it was first seen with (peaceful)
local function nearestAvatarPid(actor, actors)
    local best, bestD = nil, STORY_FIGHT_RANGE
    for _, o in ipairs(actors) do
        local pid = combat.avatarPlayerOf(o)
        if pid then
            local ok, d = pcall(function()
                if o.cell ~= actor.cell and not (o.cell.isExterior and actor.cell.isExterior) then return nil end
                return (o.position - actor.position):length()
            end)
            if ok and d and d < bestD then best, bestD = pid, d end
        end
    end
    return best
end
function combat.tickStoryFights(now, actors)
    if not mp.isSystem() or now - storyFightAt < STORY_FIGHT_POLL_S then return 0 end
    storyFightAt = now
    if actors == nil then
        local okW, w = pcall(require, 'openmw.world')
        actors = okW and w.activeActors or {}
    end
    local n = 0
    for _, a in ipairs(actors) do
        local okI, rid, cf = pcall(function() return a.recordId, a.contentFile end)
        rid = okI and type(rid) == 'string' and string.lower(rid) or nil
        if rid and story.actors[rid] and cf ~= nil and cf ~= '' and combat.avatarPlayerOf(a) == nil then
            local okd, dead = pcall(types.Actor.isDead, a)
            local okf, fight = pcall(function() return types.Actor.stats.ai.fight(a).modified end)
            if okf and type(fight) == 'number' and not (okd and dead) then
                local calm = storyCalm[a.id]
                if calm == nil then
                    if fight < forkrule.HOSTILE_FIGHT then
                        if storyCalmN >= 512 then storyCalm, storyCalmN = {}, 0 end
                        storyCalm[a.id], storyCalmN = fight, storyCalmN + 1
                    end
                elseif fight >= forkrule.HOSTILE_FIGHT then
                    local okT, tags = pcall(mp.refPhases, a)
                    if not (okT and type(tags) == 'table' and #tags > 0) then
                        -- The AI setting is written by the actor's own local script (companion.lua
                        -- MP_ScriptOrderSelf, as an ordered SetFight): a stat setter is Self-gated.
                        pcall(function() a:sendEvent('MP_ScriptOrderSelf', { kind = 'aisetting', args = { op = 'set', setting = 'fight', value = calm } }) end)
                        pcall(function() a:sendEvent('RemoveAIPackages', 'Combat') end)
                        local pid = nearestAvatarPid(a, actors)
                        local asked = pid ~= nil and combat.requestFork(a, pid, nil, nil, nil, 'self') or false -- nobody struck (finding 1615)
                        print(string.format('[mp] story fight: %s turned hostile on the shared copy (Fight %s): calmed, fork %s for player %s',
                            rid, tostring(fight), asked and 'asked' or 'not asked', tostring(pid)))
                        n = n + 1
                    end
                end
            end
        end
    end
    return n
end

-- OT3-1063 (finding 264): THE CASTER'S HALF OF AN ABSORB, PEER SIDE. Targets a player's Absorb
-- landed on, per attacker: [attackerId] = { [victimId] = { obj, casterId, at } }. Read each
-- avatarEffectsTick: the levels the instances hold (Absorb Attribute/Skill, a fortify while they
-- run) and the per-second dynamic transfer (Absorb Health/Magicka/Fatigue) go to the owner, whose
-- body is the one the player plays. Nothing lands at all (refused, reflected, absorbed by Spell
-- Absorption, fully resisted) = no instance = no gain.
local absorbTargets = {}
local absorbLast = {} -- [attackerId] = { levels = fingerprint said (nil: none yet), at = t, carry = { health = frac } }
local ABSORB_GRACE = 2 -- s: activeSpells:add is queued, the instance shows a frame later
function combat.noteAbsorbTarget(victim, attackerId, casterObj)
    local aid = tonumber(attackerId)
    if not (aid and victim and casterObj) then return end
    local t = absorbTargets[aid] or {}
    local n = 0
    for _ in pairs(t) do n = n + 1 end
    if n >= 16 and not t[victim.id] then return end
    t[victim.id] = { obj = victim, casterId = casterObj.id, at = core.getRealTime() }
    absorbTargets[aid] = t
end
-- Finding 1896: WHAT A BLADE ABSORBS. A strike enchantment lands in the engine, not through MP_CombatSpellHit, so its target
-- was never watched: the avatar held the Strength the mace took, the player who swung it got none. `with`: the record ids of
-- the ammunition and the weapon (companion.lua, on the body that was struck).
function combat.noteStrike(victim, attackerId, casterObj, with)
    for _, id in ipairs(with or {}) do
        for _, e in ipairs(type(id) == 'string' and sourceEffects(id) or {}) do
            local eid = string.lower(tostring(e.id))
            if reconcile.ABSORB_LEVEL[eid] or reconcile.ABSORB_DYN[eid] then
                return combat.noteAbsorbTarget(victim, attackerId, casterObj)
            end
        end
    end
end
local function absorbInstances(obj)
    local out = {}
    for _, sp in pairs(types.Actor.activeSpells(obj)) do
        local cid; pcall(function() cid = sp.caster and sp.caster.id end)
        local fx = {}
        for _, e in ipairs(sp.effects or {}) do
            fx[#fx + 1] = { id = e.id, affectedAttribute = e.affectedAttribute, affectedSkill = e.affectedSkill,
                magnitudeThisFrame = e.magnitudeThisFrame }
        end
        out[#out + 1] = { casterId = cid, effects = fx }
    end
    return out
end
-- The `absorb` field of attacker `aid`'s AvatarEffectsBatch entry, or nil when nothing changed.
-- { levels = { { stat = 'attr:strength', mag = 10 } }, lv = true } replaces the owner's whole set;
-- dyn = { { stat = 'health', amt = 3 } } adds what was transferred since the last report.
-- Finding 674: the FIRST report of a player says the set even when it is empty. A sim peer that started
-- again knows none of the instances its predecessor reported, and the owner still wears their gain.
function combat.absorbReport(aid, now)
    local t = absorbTargets[aid]
    local last = absorbLast[aid]
    if not t and last and last.levels == '' then return nil end
    last = last or { at = now, carry = {} }
    absorbLast[aid] = last
    local dt = math.max(0, math.min(5, now - (last.at or now)))
    last.at = now
    local levels, rates = {}, {}
    for vid, w in pairs(t or {}) do
        local alive = false
        pcall(function() alive = w.obj:isValid() and not types.Actor.isDead(w.obj) end)
        local ok, inst = false, nil
        if alive then ok, inst = pcall(absorbInstances, w.obj) end
        local lv, rt, any = {}, {}, false
        if ok then lv, rt, any = reconcile.absorbSum(inst, w.casterId) end
        if any then
            for k, m in pairs(lv) do levels[k] = (levels[k] or 0) + m end
            for k, m in pairs(rt) do rates[k] = (rates[k] or 0) + m end
        elseif not alive or (core.getRealTime() - (w.at or 0)) > ABSORB_GRACE then
            t[vid] = nil
        end
    end
    if t and next(t) == nil then absorbTargets[aid] = nil end
    local out, keys = {}, {}
    for k in pairs(levels) do keys[#keys + 1] = k end
    table.sort(keys)
    local fp = {}
    for _, k in ipairs(keys) do
        local m = math.floor(levels[k] + 0.5)
        out[#out + 1] = { stat = k, mag = m }
        fp[#fp + 1] = k .. '=' .. m
    end
    local report = nil
    local fps = table.concat(fp, ',')
    if fps ~= last.levels then
        last.levels = fps
        report = { levels = out, lv = true }
    end
    for _, stat in ipairs({ 'health', 'magicka', 'fatigue' }) do
        local amt = (last.carry[stat] or 0) + (rates[stat] or 0) * dt
        local whole = math.floor(amt)
        last.carry[stat] = (rates[stat] and amt - whole) or 0
        if whole >= 1 then
            report = report or {}
            report.dyn = report.dyn or {}
            report.dyn[#report.dyn + 1] = { stat = stat, amt = whole }
        end
    end
    if not absorbTargets[aid] and fps == '' then last.carry = {} end
    return report
end
function combat.forgetAbsorb(aid) absorbTargets[aid], absorbLast[aid] = nil, nil end -- left the world

function combat.init(d)
    deps = d
end

return combat
