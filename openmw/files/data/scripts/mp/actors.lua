-- M4 shared-NPC authority hub (GLOBAL context; wired from scripts/mp/global.lua).
-- See server/PROTOCOL.md §M4. The server grants each cell a single authority HOLDER; that
-- client simulates the cell's NPCs/creatures (normal engine AI) and broadcasts their pose /
-- stats / death. Every other client renders them as ref-keyed puppets (scripts/mp/puppet.lua
-- with enableAI(false)), driven off ActorMoveBatch. Simulation hands off seamlessly when the
-- holder leaves (Grant to the longest-present remaining occupant, epoch-guarded).
local core = require('openmw.core')
local types = require('openmw.types')
local util = require('openmw.util')
local world = require('openmw.world')
local mp = require('openmw.mp')

local json = require('scripts.mp.json')
-- teleports refused while another is in flight land on a later frame (latest wins)
local retry = require('scripts.mp.retry')
local outbox = require('scripts.mp.outbox') -- OT3-278: a conversation's result is a one-shot
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
-- OT3-268: phase-only variants of a content actor (peer only; see variants.lua)
local variants = require('scripts.mp.variants')
local ghosts = require('scripts.mp.ghosts') -- OT3-274
local forkrule = require('scripts.mp.forkrule') -- OT3-1063 (finding 200)

local actors = {}

local SNAPSHOT_SECONDS = 5
-- How often a non-holder re-sweeps its cell for actors to puppet. Cheap (per-key
-- idempotent) and must keep running: cell actors stream in after the cell-change event.
local STATS_MIN_INTERVAL = 0.25
-- Equipment changes far less often than stats and costs more to apply (the puppet has to
-- create the items), so it is diffed on a slower beat.
local EQUIP_MIN_INTERVAL = 0.5

local deps = nil -- {playerFn, ownCellKeyFn, ownIdFn, isMpPuppetFn}

-- Per-cell authority we hold: cellKey -> epoch. We only ever hold our own current cell in
-- practice, but the server addresses by cellKey, so key by it.
local held = {} -- cellKey -> { epoch, actors = { refKey -> tracked } }
local holderOfCell = {} -- cellKey -> holderId (non-holder knowledge, from ActorAuthorityInfo)
local infoEpoch = {} -- cellKey -> epoch learned as a NON-holder (M5 actor targeting)
local puppetActors = {} -- refKey -> { obj, cellKey } (NPCs we puppet as a non-holder)
function actors._puppets() return puppetActors end -- test handle

local lastSnapshot = 0
-- OT3-501 (peer cluster Stage 2): cells a cluster handover asked this peer to load (SimPrepare),
-- reported back as CellsLoaded once their actors are active here. cellKey -> true.
local pendingLoad = {}
local lastLoadCheck = 0
local nextMirror = 0
local nextAttachSweep = 0
local watchKillRecord = nil -- record whose shared kill tally the scenarios watch
local batchesIn = 0 -- diagnostic: ActorMoveBatch frames applied as a non-holder
-- refKey -> { cellKey, frame }: where MP_ActorCellChange sent an actor. obj.cell still names
-- the OLD cell until the teleport lands (end of frame, later on a retry), so a puppet
-- re-attached from a pose in that window recorded the cell it left -- and the destination's
-- detachActorPuppetsInCell never found it (a frozen NPC under its new holder).
local movedTo = {}
local frameNo = 0 -- actors.tick count
-- refKey -> true: an actor this holder gave away across a region border (MP_ActorHandoff,
-- OT3-204). It is puppeted here and driven by the other peer's poses; while it is, it is never
-- streamed from here even if those poses carry it back into a cell we hold, until that peer's
-- ActorCellChange hands it back. One simulator per actor.
local handedOff = {}
-- OT3-1063 (finding 048): refKey -> the object, for an actor this ENGINE moved out of where the
-- content files load it (a crossing this holder saw, a relayed ActorCellChange, an away move below).
-- Engine life, not session: a reconnect keeps the world as it stands, so it is never reset; a move
-- home (finding 049, actors.sendHome) clears it.
local leftHome = {}

-- --------------------------------------------------------------- ref helpers

local function refKeyOf(obj)
    -- local key, stable per session. Runtime-spawned actors (levelled lists, PlaceAt,
    -- summons) have no content RefNum: they are addressed on the wire by the net id the
    -- server gave them (actorAddr), and resolved back with actorOf.
    return 'o:' .. obj.id
end
actors._refKeyOf = refKeyOf -- test handle
-- OT3-1220: where an actor last took a landed blow; the next bar report that drops its health
-- carries it (`hit`) so the watchers' puppets bleed there. Consumed once, stale after 0.5 s.
local hitPosOf, hitPosN = {}, 0
local HIT_POS_S = 0.5
-- Finding 2101: refKey -> true: a blow landed and nobody has been told yet. Its report does not wait for the quarter of a second
-- between two (the fatigue of somebody in a fight always moves, and had taken the turn): 100 ms on average, 250 at worst.
actors.struck = {}
-- Finding 633: `by` = the record id of what an NPC struck with (nil for a player's blow). Ingmar's
-- quest asks the draugr `HitOnMe Solvistapp` on the player's own engine, where nobody strikes it.
-- Two blows in one report name a weapon only when both were the same NPC weapon's.
function actors.noteHitPos(actor, x, y, z, by)
    if not (actor and type(x) == 'number' and type(y) == 'number' and type(z) == 'number') then return end
    if hitPosN >= 2048 then hitPosOf, hitPosN, actors.lastBy, actors.struck = {}, 0, {}, {} end
    local key = refKeyOf(actor)
    if not hitPosOf[key] then hitPosN = hitPosN + 1 end
    by = type(by) == 'string' and by ~= '' and string.lower(string.sub(by, 1, 64)) or nil
    local prev = hitPosOf[key]
    if prev and prev.by ~= by and core.getRealTime() - prev.t <= HIT_POS_S then by = nil end
    actors.lastBy[key] = by
    actors.struck[key] = true
    hitPosOf[key] = { x = math.floor(x + 0.5), y = math.floor(y + 0.5), z = math.floor(z + 0.5), t = core.getRealTime(), by = by }
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    print(string.format('[mp] OT3-1220 hitpos %.0f,%.0f,%.0f', hitPosOf[key].x, hitPosOf[key].y, hitPosOf[key].z)) -- s1580's contact check
    -- @testhook end
end
local function takeHitPos(obj, hpDropped)
    local key = refKeyOf(obj)
    local h = hitPosOf[key]
    if not h then return nil end
    if not hpDropped and core.getRealTime() - h.t <= HIT_POS_S then return nil end -- not this report's
    hitPosOf[key], hitPosN = nil, hitPosN - 1
    if not hpDropped then return nil end
    return core.getRealTime() - h.t <= HIT_POS_S and { x = h.x, y = h.y, z = h.z, by = h.by } or nil
end
actors._takeHitPos = takeHitPos -- the Lua runner's handle (OT3-1220)
-- Finding 1977: WHAT A BLOW DID BESIDES TAKING HEALTH, for the bar report that follows it. `kd`: it threw the body
-- down (once a fall: `t.floored`, cleared by the pose loop when it stands again). Nothing in the bars says so
-- unless the fatigue is gone, and the copy stayed on its feet on every screen.
-- Finding 1979: a blow that took fatigue and no health (bare hands) landed. The fatigue bar alone cannot say it: a swing of
-- their own, a block and running cost it too.
actors.punched = {} -- refKey -> when
function actors.notePunch(obj)
    if not obj then return end
    actors.punched[refKeyOf(obj)] = core.getRealTime()
    actors.struck[refKeyOf(obj)] = true
end
-- Finding 2100: the armour a blow met (`arm`), by the engine's own roll here, so that everybody hears the same piece.
actors.ARMOUR = { lightarmor = 'Light Armor Hit', mediumarmor = 'Medium Armor Hit', heavyarmor = 'Heavy Armor Hit' }
actors.armourMet = {} -- refKey -> { sound, when }
function actors.noteArmour(obj, skill)
    if obj and actors.ARMOUR[skill] then actors.armourMet[refKeyOf(obj)] = { actors.ARMOUR[skill], core.getRealTime() } end
end
function actors.stoodUp(obj, t) -- asked only of a body that lay at its last report
    local ok, down = pcall(mp.isFloored, obj)
    if not (ok and down == true) then t.floored = nil end
end
function actors.blowNews(obj, t, body)
    local ok, down = pcall(mp.isFloored, obj)
    down = ok and down == true
    if down and not t.floored then body.kd = true end
    t.floored = down or nil
    local key = refKeyOf(obj)
    local at = actors.punched[key]
    actors.punched[key], actors.struck[key] = nil, nil
    if at and core.getRealTime() - at <= HIT_POS_S then body.pn = true end
    local met = actors.armourMet[key]
    actors.armourMet[key] = nil
    if met and core.getRealTime() - met[2] <= HIT_POS_S then body.arm = met[1] end
    -- Finding 1978: `blk`, the sound of the shield that stopped a blow since the last report (a block costs fatigue: there is one).
    local okB, blk = pcall(mp.takeBlock, obj)
    if okB and type(blk) == 'string' and blk ~= '' then body.blk = blk end
    return body
end
-- Finding 639: what an NPC last wounded this actor with (nil: a player, or nobody). Every report of a wounded
-- actor carries it (`was`), for whoever comes into the fight later: on their screen it stands whole and falls to
-- the value we send, and ValbrandrDraugr took that fall for the player's own blow (BM_Ingmar 40).
actors.lastBy = {}
function actors.lastBlowBy(obj) return actors.lastBy[refKeyOf(obj)] end

-- WIRE ADDRESS of an actor: content ref, or the net id of a runtime-spawned one. nil for a
-- runtime actor the server has not named yet -- it must not travel until it can be resolved
-- on the other side.
local function actorAddr(obj)
    local netId = deps and deps.netIdOf and deps.netIdOf(obj)
    if netId then return { net = netId } end
    if obj.contentFile then return { ref = obj } end
    return nil
end
actors.actorAddrOf = actorAddr -- OT3-1063 finding 294 (avatars.lua stuckArrowTick)
-- Finding 1918: the body an avatar's blow met, as the owner's own client knows it. A private copy is
-- its original there (its poses go out under that ref to the phase that sees it, variants.lua).
function actors.struckAddrFor(obj)
    local orig = variants.originalOf(obj)
    if orig then return { ref = orig } end
    return actorAddr(obj)
end

-- MAGIC THAT SHOWS ON AN NPC (#296). Everything else in an active effect is the holder's
-- business (the puppet's bars are a mirror); these change what an observer SEES or how the
-- streamed pose has to be read: an invisible guard fades, a paralysed one freezes, a
-- levitating one is not snapped to the floor. Keys are effect ids (core.magic.EFFECT_TYPE).
local ACTOR_VISIBLE_EFFECT = { invisibility = true, chameleon = true, light = true, levitate = true,
    slowfall = true, waterwalking = true, paralyze = true, sanctuary = true,
    blind = true } -- finding 1374: Falco's script asks for it (GetEffect sEffectBlind)
-- OT3-1063 (finding 012): what relayed magic SHOWS on a copy (scripts/mp/effectfx.lua). A module
-- field, not a local: this chunk's local count is near the 5.4 compiler's limit (see placeheal).
actors.effectfx = require('scripts.mp.effectfx')
-- OT3-1453: refKey -> { [local record id] = true }, what this client added to a copy from the
-- holder's ActorEffects. Kept across reset and cell unloads (the spell stays on the stored copy):
-- dropped when the puppet detaches or attaches again (actors.dropRelayedFx), or when a `full`
-- set no longer names it. Module fields: this chunk's locals are near the 5.4 limit.
actors.fxRelayed = {}
actors.FX_REFRESH_S = 2
local function visibleActives(obj)
    -- activeSpellId -> { id = record, effects = { zero-based indexes applied on a copy },
    -- glow = { indexes only SHOWN there: a shield, a burning body (effectfx.GLOW_ONLY) },
    -- self = cast by the actor on itself (its landing burst is not shown by any hit) }
    local out = {}
    pcall(function()
        for _, sp in pairs(types.Actor.activeSpells(obj)) do
            if sp.temporary and not sp.fromEquipment and sp.activeSpellId ~= nil then
                local idx, glow = {}, {}
                for _, e in ipairs(sp.effects or {}) do
                    if e.index ~= nil and ACTOR_VISIBLE_EFFECT[e.id] then idx[#idx + 1] = e.index
                    elseif e.index ~= nil and actors.effectfx.GLOW_ONLY[e.id] then glow[#glow + 1] = e.index end
                end
                if #idx > 0 or #glow > 0 then
                    local own = false
                    pcall(function() own = sp.caster ~= nil and sp.caster.id == obj.id end)
                    local by -- finding 2147: who cast it, where it matters (effectfx.concernsUs)
                    if not own and sp.caster ~= nil and actors.effectfx.WAITS_TO_BE_HIDDEN[string.lower(tostring(obj.recordId))] then
                        pcall(function() by = deps.playerIdOf and deps.playerIdOf(sp.caster) or nil end)
                    end
                    out[sp.activeSpellId] = { id = sp.id, effects = idx, glow = glow, self = own, by = by,
                        elapsed = actors.effectfx.elapsedOf(sp) } -- OT3-1453: the copy expires with this one
                end
            end
        end
    end)
    return out
end

-- Fight/Flee/Alarm base values (#229): shared like disposition (a result script's ModFight
-- or a taunt writes them on ONE engine), so they ride ActorDisposition as `ai`.
local AI_SETTINGS = { 'fight', 'flee', 'alarm' }
function actors.aiSettings(obj)
    local out = {}
    local ok = pcall(function()
        for _, k in ipairs(AI_SETTINGS) do out[k] = types.Actor.stats.ai[k](obj).base end
    end)
    return ok and out or nil
end
-- Finding 732: the Mercantile a line may set on the merchant it is about (Elbert Nermarc's discount, Gadayn
-- Andarys): every price is worked out on this page from it (tradewindow.cpp, getBarterOffer).
function actors.mercantileOf(obj)
    local ok, v = pcall(function() return types.NPC.stats.skills.mercantile(obj).base end)
    return ok and type(v) == 'number' and v or nil
end
local function aiFp(ai)
    return ai and (tostring(ai.fight) .. '/' .. tostring(ai.flee) .. '/' .. tostring(ai.alarm)) or ''
end

-- OT3-505: COMBAT MEMORY (the dialogue filters FriendHit / Attacked / Alarmed). The engine
-- that ran the fight holds it (CreatureStats on the holder); a talker's own engine never
-- did, so those INFO lines never matched. Rides ActorDisposition as `cm`, change-only like
-- `ai`. nil on an engine without the binding, and then nothing changes on the wire.
--
-- OT3-1063 (finding 015): ALARMED IS ABOUT SOMEONE. Vanilla's Alarmed is set by the one player's
-- crime and cleared when that player pays, and the guards' arrest greetings ("You violated the
-- law, %PCName...", the pay / jail / resist choice) test only it. One guard pursuing A read
-- Alarmed on every client, so B, wanted for nothing, was greeted as a criminal and could only go
-- to jail or resist. `alp` lists the players the witness is alarmed about: the engine's per-
-- character crime book (mp.combatMemory) plus the crimes clients claimed to this holder (a
-- witness's fight, a guard's chase: crime-law F4); the talker's client reads Alarmed as "about me".
-- A holder without alp (an older one) keeps the shared flag.
actors.crimePursuers = {} -- holder: playerId -> { refKey = true }, a guard's arrest chase over a client claim
local function alarmedAbout(obj, fromEngine)
    local key = refKeyOf(obj)
    local seen, out = {}, {}
    local function add(pid)
        pid = math.floor(tonumber(pid) or 0)
        if pid > 0 and not seen[pid] and #out < 512 then seen[pid] = true; out[#out + 1] = pid end
    end
    if type(fromEngine) == 'table' then for _, pid in ipairs(fromEngine) do add(pid) end end
    for pid, list in pairs(actors.crimeWitnesses) do if list[key] then add(pid) end end
    for pid, list in pairs(actors.crimePursuers) do if list[key] then add(pid) end end
    table.sort(out)
    return out
end
actors.alarmedAbout = alarmedAbout
function actors.combatMemory(obj)
    if not mp.combatMemory then return nil end
    local ok, m = pcall(mp.combatMemory, obj)
    if not ok or type(m) ~= 'table' then return nil end
    local alp = alarmedAbout(obj, m.alp)
    return { fh = math.max(0, math.min(4, math.floor(tonumber(m.fh) or 0))), att = m.att == true,
        al = m.al == true or #alp > 0, alp = alp }
end
local function cmFp(cm)
    return cm and (tostring(cm.fh) .. (cm.att and 'a' or '-') .. (cm.al and 'l' or '-')
        .. (type(cm.alp) == 'table' and table.concat(cm.alp, ',') or '')) or ''
end
actors.cmFp = cmFp
-- The receiving half: the holder's flags onto our copy of the actor. `me` = our player id.
function actors.alarmedFor(cm, me)
    if type(cm.alp) ~= 'table' then return cm.al == true end -- an older holder: the shared flag
    for _, pid in ipairs(cm.alp) do if pid == me then return true end end
    return false
end
function actors.applyCombatMemory(obj, cm, me)
    if type(cm) ~= 'table' or not mp.setCombatMemory then return false end
    local t = { fh = math.max(0, math.min(4, math.floor(tonumber(cm.fh) or 0))), att = cm.att == true,
        al = actors.alarmedFor(cm, me) }
    return (pcall(mp.setCombatMemory, obj, t))
end
-- OT3-1063 (finding 015's run, s126): A GUARD THAT REACHED US TO ARREST US IS ALARMED ABOUT US.
-- Vanilla sets Alarmed when the pursuit starts (Actors::updateCrimePursuit), so the arrest
-- greeting ("You violated the law, %PCName. Pay the court...", Pay / Jail / Resist) is the one
-- the reach opens. Here the peer's PlayerArrest and the holder's cm beat (alp, on the 0.5 s
-- disposition beat) travel apart, and a guard already beside the player reaches it in the
-- pursuit's first frame: the dialogue opened on a copy not yet alarmed about us and greeted with
-- "Since you turned yourself in voluntarily..." The arrest itself says who the guard is alarmed
-- about, so our copy takes it before the window opens; friendly hits and Attacked stay as the
-- last beat left them. The holder's next beat carries us in alp (the engine's crime book).
function actors.alarmOnArrest(guard)
    if not (mp.combatMemory and mp.setCombatMemory) then return false end
    local ok, m = pcall(mp.combatMemory, guard)
    if not ok or type(m) ~= 'table' then return false end
    return (pcall(mp.setCombatMemory, guard, {
        fh = math.max(0, math.min(4, math.floor(tonumber(m.fh) or 0))), att = m.att == true, al = true }))
end

-- OT3-356: WHAT THE HOLDER'S COPY IS DOING (GetCurrentAIPackage / GetTarget). A client's escort
-- or follow script polls them on its puppet, which runs no AI: the package read -1 and the target
-- nothing, so "wait until arrived" never passed. The holder's package type and combat target ride
-- ActorDisposition as `ap` = {t = type id (-1 none), tr = target record id?, tp = target player
-- id?, w = walks with a player?, ch = the player it goes to arrest?}, change-only like `cm`. nil on an engine without the binding.
function actors.aiPackageState(obj)
    if not mp.aiState then return nil end
    local ok, st = pcall(mp.aiState, obj)
    if not ok or type(st) ~= 'table' then return nil end
    local t = math.floor(tonumber(st.pkg) or -1)
    return { t = (t >= -1 and t <= 32) and t or -1,
        tr = type(st.target) == 'string' and st.target ~= '' and string.sub(st.target, 1, 64) or nil,
        tp = type(st.targetPlayer) == 'number' and st.targetPlayer or nil,
        w = st.with == true or nil, -- finding 1233: it walks with a player, and stops none
        ch = type(st.chases) == 'number' and st.chases or nil } -- finding 1752: it goes to arrest that player
end
local function apFp(ap)
    return ap and (tostring(ap.t) .. '>' .. tostring(ap.tr or '') .. '#' .. tostring(ap.tp or '')
        .. (ap.w and 'w' or '') .. (ap.ch and 'c' .. tostring(ap.ch) or '')) or ''
end
-- Does the holder's `ap` say the actor fights nobody? None, Wander, Travel, Escort, Follow, Activate and the
-- way back after a fight (10) all wait for a Combat package to end; the rest can run in the middle of one.
function actors.apIsCalm(ap)
    if type(ap) ~= 'table' or type(ap.t) ~= 'number' or ap.tp ~= nil or ap.tr ~= nil then return false end
    return (ap.t >= -1 and ap.t <= 4) or ap.t == 10
end
-- The receiving half: onto our puppet; an avatar target is "player" when it is our own body.
function actors.applyAiPackage(obj, ap, ownId)
    if type(ap) ~= 'table' or not mp.setPuppetAiState then return false end
    local t = math.floor(tonumber(ap.t) or -1)
    local target = ''
    if type(ap.tp) == 'number' then
        target = (ownId ~= nil and ap.tp == ownId) and 'player' or ''
    elseif type(ap.tr) == 'string' then
        target = ap.tr
    end
    -- Finding 1905: whoever fights is as busy as who goes to arrest somebody; another player's fight leaves no target here.
    return (pcall(mp.setPuppetAiState, obj, t, target, ap.w == true, ap.ch ~= nil or ap.tp ~= nil or ap.tr ~= nil))
end

local function withAddr(body, obj)
    local a = actorAddr(obj)
    if not a then return nil end
    body.ref = a.ref
    body.net = a.net
    return body
end
-- Finding 2533: a copy that fights on beyond the border is still filed under its fight's cell (variants.lua besideFight).
function actors.filedWithFight(body, obj)
    local _, ck = variants.originalOf(obj)
    if ck == nil or body.cellKey == nil or body.cellKey == ck then return end
    body.cellKey = ck
    if body.epoch ~= nil then body.epoch = actors.epochOf(ck) or 0 end
end
-- And with two simulators: the cell a note about a body is asked in (held here or not) is the copy's own, not the one it stands in.
-- `cellKey`: what the engine named, else where it stands.
function actors.noteCellOf(obj, cellKey)
    local ck
    if variants.originalOf then ck = select(2, variants.originalOf(obj)) end
    return ck or cellKey or actors.cellKeyOfObj(obj)
end
-- A copy whose fight is ours stays ours in a cell another simulator holds: it gets no puppet there (attachActorPuppets).
function actors.fightsFromHere(obj, cellKey)
    local ck
    if variants.originalOf then ck = select(2, variants.originalOf(obj)) end
    return ck ~= nil and ck ~= cellKey and actors.isHolderOf(ck) == true
end
-- OT3-720: the same, for a note the PEER's engine made about a body that may be a fork's copy.
-- A copy has no content ref and no net id, so withAddr named nothing and its Say, combat voice,
-- AI-done and travel were dropped: on its phase's screens the line was never heard and a
-- GetAiPackageDone poller waited forever. It goes as its original plus `vphase`, as its bars and
-- death do; the server relays it to that phase only, without `vphase` (worldstate.ts
-- variantHolderEvent / relayVariant).
local function withAddrOrFork(body, obj)
    local orig = variants.originalOf and variants.originalOf(obj) or nil
    if orig then
        actors.filedWithFight(body, obj)
        body.ref = orig
        body.vphase = variants.phaseOf(obj)
        return body.vphase ~= nil and body or nil
    end
    return withAddr(body, obj)
end
actors._withAddrOrFork = withAddrOrFork

-- Finding 1146: WHOSE A SUMMON IS. A page walks past another player's summon, pack animal, hireling and commanded
-- creature (mwmp/bodypass.hpp), and its copy of a summon knows no summoner. The peer's engine knows
-- (mp.servedPlayer): a player id, said with what the actor wears, on a change and to every newcomer.
function actors.servesOf(obj)
    if not (mp.isSystem() and mp.servedPlayer) then return nil end
    local ok, player = pcall(mp.servedPlayer, obj)
    if not (ok and type(player) == 'number' and player > 0) then return nil end
    -- OT3-3383: `byCommand`: only for as long as a Command holds them. They are the world's, and everybody sees them.
    local okC, byCommand = pcall(function() return mp.servedByCommand ~= nil and mp.servedByCommand(obj) == true end)
    return math.floor(player), okC and byCommand or nil
end

-- The magic an actor of ours is under, for everybody who sees it (broadcastCell). Finding 1374: also the
-- copy that stands for it in a private fight (variants.broadcast), which said nothing of its own.
function actors.effectsBeat(tracked, obj, now, cellKey, epoch)
    if not tracked.nextFx or now >= tracked.nextFx then
        tracked.nextFx = actors.nextBeat(tracked, now, 0.3)
        local present = visibleActives(obj)
        local changed = tracked.fx == nil
        for aid, v in pairs(present) do
            local was = tracked.fx and tracked.fx[aid]
            if not was then changed = true else v.by = v.by or was.by end -- by: the caster may have gone (2147)
        end
        local remove = {}
        for aid, v in pairs(tracked.fx or {}) do
            if not present[aid] then remove[#remove + 1] = { id = deps.toNet(v.id) }; changed = true end
        end
        local due = next(present) ~= nil and now >= (tracked.fxRefresh or 0)
        local hadAny = tracked.fx ~= nil and next(tracked.fx) ~= nil
        tracked.fx = present
        if next(present) ~= nil then tracked.fxEver = true end
        -- A newcomer (catchUpCell) hears even an EMPTY set of an actor that ever had one: its
        -- copy may still carry what expired or was dispelled while it was away.
        local catch = tracked.fxCatchUp and tracked.fxEver
        tracked.fxCatchUp = nil
        if (changed and (next(present) ~= nil or #remove > 0 or hadAny)) or due or catch then
            tracked.fxRefresh = now + actors.FX_REFRESH_S
            local add = {}
            for _, v in pairs(present) do
                -- OT3-1063: `glow` and `self` ride beside `effects`, which stays the applied list.
                add[#add + 1] = { id = deps.toNet(v.id), effects = v.effects,
                    glow = #v.glow > 0 and v.glow or nil, self = v.self or nil, by = v.by,
                    elapsed = (v.elapsed or 0) > 0 and v.elapsed or nil }
            end
            local msg = withAddrOrFork({ cellKey = cellKey, epoch = epoch, add = add, remove = remove, full = true }, obj)
            if msg then mp.sendEvent('ActorEffects', msg) end
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            -- OT3-1538 (s1581's discriminator): the HOLDER's own Light on the actor, read before
            -- any watcher is judged (0 here = the setup failed, not the replication).
            if mp.isSystem and mp.isSystem() then
                local lm = 0
                pcall(function() local e = types.Actor.activeEffects(obj):getEffect('light'); lm = e and e.magnitude or 0 end)
                print(string.format('[npcfx] peer %s light=%s', tostring(obj.recordId), tostring(lm)))
            end
            -- @testhook end
        end
    end
end
variants.effectsBeat = actors.effectsBeat
variants.servesOf = actors.servesOf -- finding 1146

-- The actor a relayed body names, here: a content ref, or our copy of a net actor.
local pendingDeaths = {} -- refKey -> { obj, at, cellKey }: dead by the world's word, not yet a puppet here (actors.keepDeath)
-- OT3-616: A RECORDED DEATH IS NOT A DEATH SEEN. The cell state lists the actors already dead
-- and their puppets are killed to match; that kill's death animation set the engine's died flag,
-- so the corpse's script read OnDeath == 1 on EVERY arrival: a character who walked in later, or
-- a bystander who relogged beside the body, ran the kill's consequences on its own engine (s430:
-- B's journal took the writ's stage 90 after the relog, long after the server's 15 s bystander
-- window). A body that is alive here when the record kills it is muted first (mp.muteOnDeath:
-- OnDeath reads 0 on it); one this engine was shown dying (MP_ActorDeath, `sawDie`) never is,
-- so a list that repeats a death in the frames before its animation ends takes nothing from
-- the witnesses.
local sawDie = {} -- refKey -> true: its death was shown live here this session
-- Finding 630 (holder): refKey -> true: a script's Resurrect order is what stands this body up, so
-- its revive edge says `script` and the clients keep its script's variables (reviveLocal).
actors.scriptRisen = {}
actors.risen = {} -- finding 529: refKey -> true: the server brings it back, its place is still to be given
-- OT3-781 (s595 on d28601ee): THE REVIVE THAT CAME TOO EARLY. A viewer's copy is only ever stood
-- up by the relayed ActorRevive, and one that arrived while the cell was still loading (the
-- server asks the holder from the viewer's own cell-entry state send) named a ref that did not
-- resolve yet and was dropped: B's engine kept Melar Baram's corpse while the peer's living body
-- fought B from it (swing probes "active=death2", two deaths). Two repairs: an unresolved revive
-- waits up to REVIVE_RETRY_S for its ref (as recorded deaths do), and a puppet dead HERE whose
-- holder reports it alive is stood up -- except right after a death was applied here (a bar
-- report from before the kill still in flight) or when the world RECORDED it dead for us (a
-- death the server listed is undone only by its revive).
local REVIVE_RETRY_S, STATS_REVIVE_GUARD_S = 30, 1.5
local pendingRevives = {} -- { data = the ActorRevive body, untilT = realtime }
local killedAt = {} -- refKey -> realtime a death was applied here
local recordedDead = {} -- refKey -> true: killed here by the world's record (not a live death)
-- OT3-839 (s595 on 75690b46): A CORPSE THIS ENGINE KEPT WHILE ITS DEATH WAS FORGOTTEN. A viewer's
-- engine keeps a cell it left in memory, corpse and all. The death's undoing reached it by three
-- roads, all live: the relayed ActorRevive (the holder's revive edge), the holder's bars after the
-- resurrect, and a holder swing. A killer who walked back in a second after the holder stood the
-- actor up missed all three: the edge and the bars went out to whoever was in the cell then (B),
-- and a standing actor's bars do not change again. A never saw Melar Baram stand although the
-- server asked the holder four times. THE RECORD DECIDES: a state send for the cell that no
-- longer lists a death this engine took from the network AFTER it applied it (past the kill
-- guard) has forgotten that death, so the puppet stands up. Only network deaths: a content
-- corpse (an NPC placed dead) is no one's death to forget.
local netDeadAt = {} -- refKey -> realtime this engine's copy was killed by the network
-- Server-authoritative kill tallies, re-asserted every mirror tick (MP_WorldKillCount): record id -> count.
local authKills = {}
-- Finding 1465: the server has spoken for this body's death; the end of its fall adds none.
function actors.deathCounted(obj)
    -- Finding 1537: also of a record without a number. No number means that this character has killed none of them, and
    -- nothing took the engine's own one back (authKills): a stranger's kill of somebody named read as theirs until the next login.
    if obj and mp.deathCounted then pcall(mp.deathCounted, obj) end
end
local lastRecord = {} -- cellKey -> { listed = refKey set, at = realtime }: the last state send (viewer cells)
local function killRecorded1(obj, key)
    killedAt[key] = core.getRealTime()
    netDeadAt[key] = killedAt[key]
    recordedDead[key] = true
    local okD, dead = pcall(types.Actor.isDead, obj)
    if okD and not dead and not sawDie[key] and mp.muteOnDeath then pcall(mp.muteOnDeath, obj, true) end
    -- OT3-2679: nor is it seen or heard: the body lies there. Before, everybody who had died in a place cried
    -- out and fell once more at every page load, and in front of every friend who came later.
    if okD and not dead and not sawDie[key] then
        actors.deathCounted(obj)
        if mp.layDead then pcall(mp.layDead, obj) end
    end
    pcall(function() obj:sendEvent('MP_Kill', {}) end)
end
actors._killRecorded1 = killRecorded1
local onDeathWatch = {} -- s214 diagnostics: granted bodies watched for a few seconds (MP_ActorOnDeath)
function actors.refValid(ref) return ref and ref:isValid() end
local function actorOf(data)
    -- OT3-268: the original's ref plus `vphase` means the variant in that phase -- never the original.
    if data.vphase ~= nil then return variants.resolve(data) end
    if data.net ~= nil and deps and deps.objOfNet then
        local obj = deps.objOfNet(data.net)
        if obj and obj:isValid() then return obj end
        return nil
    end
    local ref = data.ref
    local ok, valid = pcall(actors.refValid, ref) -- OT3-2704: named, asked for every pose
    return (ok and valid) and ref or nil
end

-- Runtime actors the holder has asked the server to name (netId pending).
local netPending = {}
-- OT3-751: when a pending body was first seen at count 0 (see the prune in actors.tick).
local netPendingZero = {}
local NET_PENDING_GRACE_S = 1

local cellKeyOf = shared.cellKeyOf

-- OT3-1165: is this body disabled in this engine's world? (unreadable: no)
function actors.readEnabled(o) return o.enabled end -- a field: this chunk's locals are near 5.4's limit
function actors.isDisabled(obj)
    local ok, en = pcall(actors.readEnabled, obj)
    return ok and en == false
end
-- OT3-1165: A TAGGED ACTOR STREAMS UNDER ITS TAG HOME. The cell whose phase view tagged it
-- (objects.phaseHomeOf) is the only one whose tag-set ids name its tags, and the server judges a
-- viewer's phase key per cell, from that cell. An NPC that wanders over the border into an
-- exterior next to it (duma gro-lag2: placed 37 u from -9,5) stays in its home's batches and
-- events while we hold both cells; anywhere else broadcastCell holds it back. Never untagged.
function actors.tagHomeFor(obj, key, id)
    local home = deps.phaseHomeFn and deps.phaseHomeFn(obj, id) or nil
    if home == nil or home == key or not held[home] or not held[key] then return home end
    local hx, hy = tostring(home):match('^(%-?%d+),(%-?%d+)$')
    local kx, ky = tostring(key):match('^(%-?%d+),(%-?%d+)$')
    if hx and kx and math.abs(tonumber(hx) - tonumber(kx)) <= 1 and math.abs(tonumber(hy) - tonumber(ky)) <= 1 then return home, true end
    return home
end
-- Live NPCs/creatures bucketed by cell key, excluding the player and any MP puppets
-- (remote-player avatars we spawned — those are driven by player move frames, and
-- driving/broadcasting them as actors would double-drive them). ONE scan of activeActors:
-- the holder used to rescan every actor once per held cell per tick (#267).
--
-- Finding 618: ONE QUESTION A FRAME PER ACTOR. The stream asked the engine for each actor's id, cell,
-- position, rotation, speeds, stance and so on one at a time: 26 crossings and more, for actors nothing
-- happens to. mp.streamBody answers all of it at once, with a number that stands for the object: what
-- never changes (its id string, its kind) is asked once and kept in its row. The values are the ones
-- the single properties give (heldcost.lua runs both). `list.rows[i]` is the row of `list[i]`, good for
-- this frame only; nil (no peer, an older engine, an actor the call failed on) = asked one at a time.
actors.rows = {}
actors.rowScan = 0
function actors.readBody(obj)
    local ok, num, place, gx, gy, count, x, y, z, yaw, pitch, walk, speed, dead, stance, using, kind, bars, gear, mind, stride
        = pcall(mp.streamBody, obj)
    if not ok or num == nil then return nil end
    local r = actors.rows[num]
    if not r then
        local id = obj.id
        r = { id = id, key = 'o:' .. id, content = obj.contentFile ~= nil,
            player = types.Player.objectIsInstance(obj), npc = types.NPC.objectIsInstance(obj) }
        actors.rows[num] = r
    end
    if place ~= 2 then
        r.gx, r.cellKey = nil, place == 1 and cellKeyOf(obj.cell) or nil
    elseif r.gx ~= gx or r.gy ~= gy then
        r.gx, r.gy, r.cellKey = gx, gy, gx .. ',' .. gy
    end
    r.count, r.x, r.y, r.z, r.yaw, r.pitch, r.walk, r.speed = count, x, y, z, yaw, pitch, walk, speed
    r.dead, r.stance, r.using, r.kind, r.bars, r.gear, r.mind = dead, stance, using, kind, bars, gear, mind
    r.stride = stride ~= nil and stride >= 0 and stride or nil -- OT3-3165: where a creature is in its stride (mwmp/stride.hpp)
    r.scan = actors.rowScan
    return r
end
local function actorsByCell(withRows, page) -- `page`: the browser's probe asks (OT3-2763), no peer
    local out = {}
    local tagHomes = mp.isSystem() and deps.anyPhaseHomeFn and deps.anyPhaseHomeFn() -- OT3-1165
    local read = withRows and (page or mp.isSystem()) and mp.streamBody and actors.readBody or nil
    if read then
        actors.rowScan = actors.rowScan + 1
        if actors.rowScan % 1200 == 0 then -- a minute: the rows of actors that are gone
            for num, r in pairs(actors.rows) do if actors.rowScan - r.scan > 1200 then actors.rows[num] = nil end end
        end
    end
    for _, obj in ipairs(world.activeActors) do
        local r = read and read(obj)
        local id = r and r.id
        local ours
        if r then ours = not r.player else ours = obj:isValid() and not types.Player.objectIsInstance(obj) end
        if ours
            and not deps.isMpPuppetFn(obj, id)
            and not ghosts.isGhost(obj, id) then -- OT3-274: a ghost is ours alone: never streamed, named or re-puppeted
            local key
            if r then key = r.cellKey else key = cellKeyOf(obj.cell) end
            if key and tagHomes then
                local home, regroup = actors.tagHomeFor(obj, key, id)
                if regroup then key = home end
            end
            if key then
                local list = out[key]
                if not list then list = {}; out[key] = list end
                list[#list + 1] = obj
                if r then
                    list.rows = list.rows or {}
                    list.rows[#list] = r
                end
            end
        end
    end
    return out
end

local function cellActors(cellKey)
    return actorsByCell()[cellKey] or {}
end

-- OT3-897: which of two actors of one record the probe row shows. The body the holder drives
-- beats a local-only twin (s157 #166); between two of the same kind, the one nearer the player
-- (squared flat distances; with either unknown the first one seen stays, as before).
function actors.probePrefers(curPuppet, curD2, candPuppet, candD2)
    if candPuppet ~= curPuppet then return candPuppet == true end
    return curD2 ~= nil and candD2 ~= nil and candD2 < curD2
end

-- --------------------------------------------------------------- holder mode

-- pcall targets, module-level: a closure per actor per tick was garbage at 20 Hz x N (#267).
local function speedsOf(obj) return types.Actor.getWalkSpeed(obj), types.Actor.getCurrentSpeed(obj) end
local function stanceOf(obj) return types.Actor.getStance(obj) end
-- Bit 3 (use, the player pose's bit): the AI's wind-up-to-release window, plus a spell cast
-- in flight -- setAttackingOrSpell drops the moment the cast animation starts, so the 10 Hz
-- sample would miss every spell without the animation read (#288).
-- The cast half comes from companion.lua on the actor itself (mpActorCasting): openmw.animation
-- does not load in this global script, and the require used to throw inside the pcall, so no
-- NPC spell ever reached another screen (s172).
local casting = {}
function actors.noteCasting(obj, on)
    if obj and obj:isValid() then casting[refKeyOf(obj)] = on == true or nil end
end
local function attackingOf(obj)
    return (mp.isAttacking(obj)) or casting[refKeyOf(obj)] == true
end

-- WHAT THE BODY ACTUALLY DID, per actor: getCurrentSpeed is the formula speed, and a creature
-- whose run animation carries it (root motion) covers ground well past it -- a mudcrab in
-- pursuit at 34-80 u/s against a formula 28. The run bit never went out, every other screen
-- walked it at 28, and it fell behind into a far-gap teleport every few seconds (s190, prod
-- 2026-10-16 "enemies teleport side to side"). Measured over at least 0.2 s between samples.
local movedFrom = {}
-- Pruned, or the peer kept one entry per actor it ever streamed (every summon and respawn is a
-- new id) for the life of the world. An entry not sampled for 10 s is only a stale baseline.
local movedPrunedAt = 0
local function actualSpeed(key, pos)
    local now = core.getRealTime()
    if now - movedPrunedAt > 30 then
        movedPrunedAt = now
        for k, old in pairs(movedFrom) do
            if now - old.t > 10 then movedFrom[k] = nil end
        end
    end
    local m = movedFrom[key]
    if not m then movedFrom[key] = { x = pos.x, y = pos.y, t = now, v = 0 }; return 0 end
    local dt = now - m.t
    -- 0.5 s, not 0.2: at the peer's 20 fps a 0.2 s window holds 4 frames, so one frame more or
    -- less read a steady walk 25 % fast -- past the run threshold (see actorPose).
    if dt >= 0.5 then
        local d = math.sqrt((pos.x - m.x) ^ 2 + (pos.y - m.y) ^ 2)
        m.v = d < 512 and d / dt or 0 -- a teleport is not a speed
        m.x, m.y, m.t = pos.x, pos.y, now
    end
    return m.v
end

-- `r`: the actor's row of this frame (actors.readBody), `into`: a pose of its own to fill again.
-- Finding 2062: WHO SNEAKS BECAUSE A SCRIPT SAID SO (Fargoth on his way to the stump). The simulator's body walked upright and
-- a third faster than it should, and upright on every friend's screen: only the page whose script it was saw him crouch.
actors.creeping = {} -- object id -> true
function actors.setCreeping(obj, on)
    local ok, id = pcall(function() return obj.id end)
    if not ok or not mp.setForceSneak or on == (actors.creeping[id] == true) then return end
    actors.creeping[id] = on or nil
    pcall(mp.setForceSneak, obj, on)
end
-- Finding 2689: object id -> when somebody was first read dead. By the id and not in the cell's row: a cell let go and
-- taken up again must not start the half second anew. One number for each of them, until they strike again.
actors.fell = {}
-- Finding 2680: the same for ForceRun (Baslod, who flees from Raven Rock's guards). The pose needs no word of its own: it reads the speed.
actors.hurrying = {} -- object id -> true
function actors.setHurrying(obj, on)
    local ok, id = pcall(function() return obj.id end)
    if not ok or not mp.setForceRun or not on and not actors.hurrying[id] then return end -- said each time: a respawn takes the flag off under the same id
    actors.hurrying[id] = on or nil
    pcall(mp.setForceRun, obj, on)
end
local function actorPose(obj, r, into)
    local pos = r or obj.position
    local id = r and r.id or obj.id
    local okV, walkSpeed, speed = true, nil, nil
    if r then walkSpeed, speed = r.walk, r.speed else okV, walkSpeed, speed = pcall(speedsOf, obj) end
    if not okV then walkSpeed, speed = 0, 0 end
    -- MEASURED ONLY WHERE THE FORMULA LIES. A creature's run animation carries it past its
    -- formula speed (root motion, s190), so for a creature what it covered decides. An NPC moves
    -- at exactly its formula speed, run or walk, and the measurement only added noise: a walking
    -- townsperson read as running for a moment, every other screen played the run, then the
    -- walk -- "NPCs start sprinting and go back to walking" (prod 2026-10-23).
    local isNpc
    if r then isNpc = r.npc else isNpc = types.NPC.objectIsInstance(obj) end
    local measured = isNpc and 0 or actualSpeed(id, pos)
    local animVel = walkSpeed > 0 and (math.max(speed, measured / 1.2) / walkSpeed) or 0 -- 1.2: a walk's measured jitter is not a run
    -- Coarse AI-package hint from motion (reading a foreign actor's AI package is not
    -- exposed to global scripts; motion is a good enough facing/anim hint for puppets).
    -- Bit 0 (run): types.Actor.isRunning does not exist, so the bit was never set and a running
    -- guard outpaced its walking puppet into a snap every cooldown (#286). Motion decides:
    -- faster than a walk is a run.
    local flags = 0
    -- ...and a creature's run has HYSTERESIS: in at 1.15x a walk, out only below 1.02x, so a
    -- measurement wobbling round one threshold does not flip the gait every window.
    local m = movedFrom[id]
    local running = animVel > ((m and m.run) and 1.02 or 1.15)
    if isNpc then running = animVel > 1.05 end -- the formula is clean: a run is 2-3x a walk
    if m then m.run = running end
    if running then flags = flags + 1 end
    if actors.creeping[id] then flags = flags + 2 end -- finding 2062
    -- Posture (bits 4/5, the player pose's bits): an NPC fighting someone on the holder must
    -- look like it everywhere else -- weapon out, spell readied -- or a player takes damage
    -- from a body standing at ease. puppet.lua mirrors the stance; it still never swings.
    local okS, stance = true, nil
    if r then stance = r.stance else okS, stance = pcall(stanceOf, obj) end
    if okS then
        if stance == types.Actor.STANCE.Weapon then flags = flags + 16 end
        if stance == types.Actor.STANCE.Spell then flags = flags + 32 end
    end
    local okU, using = true, nil
    if r then using = r.using or casting[r.key] == true else okU, using = pcall(attackingOf, obj) end
    -- Finding 2689: THE DEAD STRIKE NO BLOW. The engine's mark is taken off at a resurrect, not at a death: whoever fell while drawing
    -- back kept it as a corpse, and a page that first heard of it later took it for a sign of life (puppet.lua aliveOnHolder).
    -- Not in the moment of the fall: a pose is there before the word of the death, and the mark going out would let the blow go, with
    -- its swish. Half a second later every copy lies, and a page asks no sooner than 1.5 s after a death (STATS_REVIVE_GUARD_S).
    if okU and using then
        local okD, dead = true, r and r.dead
        if not r then okD, dead = pcall(types.Actor.isDead, obj) end
        if okD and dead then
            local t = core.getRealTime()
            actors.fell[id] = actors.fell[id] or t
            using = t - actors.fell[id] <= 0.5
        else
            actors.fell[id] = nil
        end
    end
    if okU and using then
        flags = flags + 8
        -- Finding 570: bits 6-7, which attack (1 chop, 2 slash, 3 thrust), as a player's pose says it.
        local okK, kind = true, r and r.kind
        if not r then okK, kind = pcall(function() return mp.attackKind(obj) end) end
        if okK and type(kind) == 'number' then flags = flags + 64 * (math.floor(kind) % 4) end
    end
    local netId = deps and deps.netIdOf and deps.netIdOf(obj, id)
    local p = into or {}
    p.obj = (not netId) and obj or nil
    p.net = netId
    p.x, p.y, p.z = pos.x, pos.y, pos.z
    -- (the pitch: flyers/swimmers level off without it, #291)
    if r then p.yaw, p.pitch = r.yaw, r.pitch else p.yaw, p.pitch = obj.rotation:getYaw(), obj.rotation:getPitch() end
    p.flags = flags
    p.animVel = animVel
    p.stride = r and r.stride or nil
    return p
end

-- OT3-1464 (s1164 on 91d737a5): A BORN CORPSE NEVER DIES. Some content actors are corpses in the
-- record itself: an NPC_ with non-autocalc NPDT health 0 (Ashamanu, Processus Vitellius, Ralen
-- Hlaalo, the "dead ..." bodies: 87 records in the three masters) loads dead on every engine
-- (Npc::ensureCustomData: setHealth(0) -> dead, no death animation). Reported as an ActorDeath the
-- first time the holder tracked it, it became a death nobody caused: credited as the phase kill of
-- whoever's enable showed it first (their `dead` fact, the quest loot paid, the body hidden), then
-- "revived" for the next phase (a resurrect at base 0 stands it up ALIVE at 0 HP: no death for B,
-- no loot, no corpse). A born corpse is the record's state: no death edge (its loot is still seeded,
-- it is looted from the body as in the single-player game), and never stood up.
-- `aliveSeen`: a tracked actor that was alive once and then died with base 0 (a script's SetHealth 0
-- kill, OT3-799 Dandras) died for real and keeps its death edge.
function actors.bornCorpse(obj, tracked)
    if tracked and tracked.aliveSeen then return false end
    local okd, dead = pcall(types.Actor.isDead, obj)
    if not (okd and dead) then return false end
    local okh, h = pcall(function() return types.Actor.stats.dynamic.health(obj) end)
    if not okh or h == nil then return false end
    local okb, base = pcall(function() return h.base end)
    return okb and type(base) == 'number' and base <= 0
end

local function dynSnapshot(obj)
    local d = types.Actor.stats.dynamic
    local function stat(s)
        return { c = math.floor(s.current + 0.5), b = math.floor(s.base + 0.5) }
    end
    return { hp = stat(d.health(obj)), mp = stat(d.magicka(obj)), ft = stat(d.fatigue(obj)) }
end

-- OT3-267: PHASE-TAGGED ACTORS GO OUT IN THEIR OWN BATCHES. The server sends the tag-set ids
-- of a phased cell (ActorPhaseSets, right after its WorldCellState): 'k1+k2' (the sorted phase
-- keys a ref is present in) -> a small id. A tagged actor rides the batch of its set, with the
-- id in the epoch's high byte (PROTOCOL.md "Phase-tagged actor batches"), so the server relays
-- it only to the viewers of those phases without decoding a pose. A cell the server never
-- named (every unphased cell) pays nothing per frame: no lookup, one batch, as before.
local phaseSets = {} -- cellKey -> { sets = { ['k1+k2'] = id }, gen = n }
local phaseGen = 0
local TAG_EPOCH_UNIT = 16777216 -- 2^24: the id sits in bits 24..31
local PHASE_RECHECK = 1.0       -- s: re-read a tracked actor's tags (objects.lua may retag later)

-- The tag-set id an actor streams under: 0 = untagged (every phase), false = tagged with a set
-- the server has not named yet -- held back rather than sent untagged, which would show a
-- phase-only actor to every phase. Cached per tracked actor until the mapping changes.
local function actorTagId(ps, tracked, obj, now)
    if tracked.phaseGen == ps.gen and tracked.phaseAt and now - tracked.phaseAt < PHASE_RECHECK then
        return tracked.phaseId
    end
    local id = 0
    local ok, keys = pcall(mp.refPhases, obj)
    if ok and type(keys) == 'table' and #keys > 0 then
        -- Finding 121 (OT3-1063): a private spawn's `own:<world>` key (finding 120) is a collision
        -- key only. The server never names a set with it (its audience is the owner's world,
        -- refPresentFor), so looked up as is, a private fabricant or assassin in a PHASED cell was
        -- held back for good: frozen on its owner's screen. Streamed by its phase keys alone.
        local sorted = {}
        for _, k in ipairs(keys) do
            -- Finding 976: 'pvp' (tagDuelCompanions below) is a collision key too.
            if type(k) ~= 'string' or (k:sub(1, 4) ~= 'own:' and k ~= 'pvp') then sorted[#sorted + 1] = k end
        end
        if #sorted > 0 then
            table.sort(sorted)
            id = ps.sets[table.concat(sorted, '+')] or false
        end
    end
    tracked.phaseGen, tracked.phaseAt, tracked.phaseId = ps.gen, now, id
    return id
end
actors.actorTagId = actorTagId -- tests (finding 121)

-- OT3-805: A SUMMON STANDS IN ITS SUMMONER'S PHASES. A runtime actor the engine summoned for a
-- phase-tagged actor (Almalexia [kA] casting Summon Fabricant in Sotha Sil's dome, s718) was
-- created untagged, and an untagged ref meets every phase (mwmp/phases.hpp phaseMasksMeet): the
-- fabricants fought B, a base-phase player who could not even see Almalexia. The summon takes
-- the summoner's tags (mp.summonerOf, the engine's noteSummon) and follows them when they change
-- (re-read every PHASE_RECHECK). The summoner must be a world actor -- a content ref or a
-- variant, whose tag set the server names (stream.ts) -- never an avatar body: an avatar is
-- tagged with its player's key, a set the stream may not name, and a summon held back for an
-- unnamed set would vanish from its own master's screen. An untagged summoner (every unphased
-- cell) leaves the summon untagged and untouched, exactly as before. Peer only.
-- OT3-819: A SUMMON FROM A PHASE'S FIGHT IS NOT IN THE BASE. A summoner can be tagged 'base' and
-- a phase at once only because the ESM ref is enabled and some other character's world disables
-- it (s718: Almalexia is `base+<kA>`, each character's Sotha_Alma disable being their own fact).
-- Her fabricants took `base+<kA>` and fought B, a 'base' player. So while the summoner fights an
-- avatar whose phase is one of its non-base tags, the summon drops 'base' (and keeps it dropped
-- once that fight has no target any more, until the summoner's own tags change). A summoner that
-- fights a 'base' avatar, an NPC, or nobody keeps every tag: a shared fight stays shared, and a
-- summoner tagged 'base' alone always keeps 'base'.
local spawnTags = {} -- obj.id -> { at, str = 'k1+k2' ('' = untagged), keys, src = summoner's tags, noBase }
local spawnTagsN = 0
local function spawnerPhases(obj)
    local okm, master = pcall(mp.summonerOf, obj)
    if not (okm and master) then return true, nil end
    if deps and deps.isMpPuppetFn then
        local okp, isAvatar = pcall(deps.isMpPuppetFn, master)
        if okp and isAvatar then return true, nil end
    end
    local ok, keys = pcall(mp.refPhases, master)
    if not ok then return false end -- a summoner no longer resolvable: keep what the summon has
    if type(keys) ~= 'table' or #keys == 0 then return true, nil end
    -- Finding 2105: a key lent to a companion for its leader's private enemy goes to its summon too, but in the engine only (`owns`):
    -- told to the server, it would make the summon a private spawn.
    local given = actors.lentKeys and actors.lentKeys(master) or {}
    local sorted, owns = {}, {}
    for _, k in ipairs(keys) do
        local to = given[k] and k:sub(1, 4) == 'own:' and owns or sorted
        to[#to + 1] = k
    end
    table.sort(sorted)
    table.sort(owns)
    return true, sorted, master, owns
end
-- OT3-819: the phase key of the avatar `master` is fighting, or nil (no fight, or not an avatar).
local function fightPhase(master)
    if not (mp.aiState and deps and deps.avatarPhaseFn) then return nil end
    local ok, st = pcall(mp.aiState, master)
    if not (ok and type(st) == 'table' and type(st.targetPlayer) == 'number') then return nil end
    local okk, key = pcall(deps.avatarPhaseFn, st.targetPlayer)
    return (okk and type(key) == 'string' and key ~= '') and key or nil
end
-- Without 'base' when the summoner is in the base AND a phase, and its fight is that phase's.
local function fightTags(keys, master, c, src)
    if not keys or #keys < 2 then return keys, false end
    local hasBase, hasFight = false, false
    local fight = fightPhase(master)
    for _, k in ipairs(keys) do
        if k == 'base' then hasBase = true elseif k == fight then hasFight = true end
    end
    if not hasBase then return keys, false end
    local drop = (fight ~= nil and hasFight) or (fight == nil and c ~= nil and c.noBase and c.src == src)
    if not drop then return keys, false end
    local out = {}
    for _, k in ipairs(keys) do if k ~= 'base' then out[#out + 1] = k end end
    return out, true
end
-- The tags `obj` inherited from its summoner (sorted), or nil: what the server is told. Applies them on the engine, with the lent ones.
function actors.inheritSpawnerPhases(obj, now)
    if not (mp.isSystem() and mp.summonerOf and mp.refPhases and mp.setRefPhases) then return nil end
    local okid, oid = pcall(function() return obj.id end)
    if not okid or oid == nil then return nil end
    local c = spawnTags[oid]
    if c and now - c.at < PHASE_RECHECK then return c.keys end
    local ok, keys, master, owns = spawnerPhases(obj)
    if not ok then return c and c.keys or nil end
    local src = keys and table.concat(keys, '+') or ''
    local noBase
    keys, noBase = fightTags(keys, master, c, src)
    local all, given = keys, nil
    if keys and #keys > 0 and owns and #owns > 0 then -- untagged it meets everybody already
        all, given = {}, {}
        for _, k in ipairs(keys) do all[#all + 1] = k end
        for _, k in ipairs(owns) do all[#all + 1] = k; given[k] = true end
    end
    local want = all and table.concat(all, '+') or ''
    local had = c and c.str or ''
    if want ~= had then
        pcall(mp.setRefPhases, obj, all or {})
        print(string.format('[mp] summon phases: %s %s -> %s', tostring(obj.recordId), had == '' and '-' or had,
            want == '' and '-' or want))
    end
    if not c then
        if spawnTagsN >= 2048 then spawnTags, spawnTagsN = {}, 0 end
        spawnTagsN = spawnTagsN + 1
    end
    spawnTags[oid] = { at = now, str = want, keys = keys, src = src, noBase = noBase, lent = given }
    return keys
end

-- Finding 610: THE CHANGE CHECKS BELOW FOLLOW A CHANGE. The bars, the gear and what
-- ActorDisposition carries were read into Lua, made into strings and compared, for every actor of
-- every held cell, every frame: about half the holder's Lua time for actors nothing happened to.
-- The engine's stamps (mp.actorStamp, three numbers) say whether any of it moved since the last
-- full read; what is sent, and in which frame, is the same (peerstream.lua). The one input the
-- engine cannot see is the crimes clients claimed to this holder (alarmedAbout): `mindGen` counts
-- those. Without stamps (no peer, or an older engine) everything is read as before.
actors.mindGen = 0
-- Finding 516: WHEN THIS ACTOR IS NEXT READ (equipment, visible magic, mood). The beat used to move on
-- only when something had been sent, so an NPC nobody touched was read in full on every frame, in
-- every held cell. It moves on after every read, and each actor has its own place in the half second
-- (`at` = which of its reads, 0..1), so a cell's actors do not all fall on one frame.
-- With the engine's stamps (finding 610) gear and mood are read only when they moved, so there is
-- nothing to spread: a change goes out in its own frame, and the next one half a second later.
actors.beats = 0
function actors.nextBeat(tracked, now, at)
    if not tracked.beat then actors.beats = (actors.beats + 1) % 10; tracked.beat = actors.beats / 10 end
    local place = tracked.beat + at
    return (math.floor(now / EQUIP_MIN_INTERVAL - place + 1e-3) + 1 + place) * EQUIP_MIN_INTERVAL
end

local function broadcastCell(cellKey, epoch, cell, now, live)
    local batch = {}
    local stampOf = mp.isSystem and mp.isSystem() and mp.actorStamp or nil
    -- OT3-267: only a cell the server named phases for splits; an epoch past 2^24 cannot carry
    -- the id, so its tagged actors are held back (never sent untagged).
    local ps = mp.refPhases and phaseSets[cellKey] or nil
    local tagged = nil -- id -> poses
    local tagHomes = deps.phaseHomeFn and deps.anyPhaseHomeFn and deps.anyPhaseHomeFn() or false -- OT3-1165
    -- THE WORLD'S RECORD OF THIS CELL, once it is loaded here. The holder used to simulate
    -- from a vanilla load: a door the players opened stayed shut for its pathing, a smuggler
    -- they killed stood up again after every restart. The grant asks once too, but the
    -- engine may not have the cell yet then; the first actor seen is the sure sign it does.
    if not cell.resynced and #live > 0 then
        cell.resynced = true
        mp.sendEvent('ResyncRequest', { cellKey = cellKey })
    end
    -- RUNTIME-SPAWNED ACTORS (levelled lists, PlaceAt, summons) exist on this engine only.
    -- Ask the server to name each one; it becomes a net object every client builds from the
    -- record (ObjectPlace with actor=true) and this stream addresses by net id. Until it is
    -- named nothing about it travels -- nobody could resolve it -- so it is left out below.
    local addressable = {}
    local rows, keep = live.rows, {} -- finding 618
    for i, obj in ipairs(live) do
        local r = rows and rows[i] or nil
        local id = r and r.id
        local count, content, key
        if r then count, content, key = r.count, r.content, r.key else count, content, key = obj.count, obj.contentFile, refKeyOf(obj) end
        -- Finding 1462: WHOEVER STANDS IN A CELL WE HOLD IS OURS TO SIMULATE. A revoke makes puppets of the
        -- left cell's actors (AI off, every blow cancelled) and the next grant frees only those filed there:
        -- a companion crosses a frame after the revoke, with its leader's body, and stood here so for good.
        local frozen = puppetActors[key]
        if frozen and not handedOff[key] then
            actors.dropRelayedFx(key, frozen.obj)
            puppetActors[key] = nil -- before the event: mpPuppetDetached keeps the script of a counted puppet
            pcall(function() obj:sendEvent('MP_Detach', {}) end)
            print(string.format('[mp] actor %s came into %s as a puppet: simulated here again', guard.rid(obj), tostring(cellKey)))
        end
        -- OT3-805: before it is named or streamed, a summon takes its summoner's phases.
        local inherited = nil
        if count ~= 0 and not content then inherited = actors.inheritSpawnerPhases(obj, now) end
        -- COUNT 0 IS GONE. An expired summon is deleted with count 0 and stays valid; listed as
        -- live it was never "gone" below, so no ObjectDelete went out and every client's copy of
        -- the skeleton stood there for good, with no pose stream (npcNoPose, prod 2026-10-23).
        if count == 0 then
        elseif handedOff[key] and puppetActors[key] then
            -- another peer simulates it (OT3-204): its poses, not ours
        elseif variants.isVariant(obj, id) then
            -- OT3-268: streamed by variants.broadcast below, under its original's ref; never named
        elseif content or (deps.netIdOf and deps.netIdOf(obj, id)) then
            addressable[#addressable + 1] = obj
            keep[#addressable] = r
        elseif not netPending[obj.id] and mp.isSystem() and mp.takeScriptPlaced
            and types.Actor.objectIsInstance(obj) and select(2, pcall(mp.takeScriptPlaced, obj)) == true then
            -- OT3-278: THE PEER'S OWN COPY OF A PlaceAtPC / PlaceAtMe. Every script that places an
            -- actor is client- or both-class (script-classes.json), and the client that ran it has
            -- already asked for it (a private QuestSpawn, made with world.createObject, never
            -- marked). This one stands at the parked dummy for nobody: removed, never named.
            netPending[obj.id] = true
            print('[mp] peer script spawn dropped: ' .. tostring(obj.recordId) .. ' in ' .. tostring(cellKey))
            pcall(function() obj:remove() end)
        elseif not netPending[obj.id] and deps.requestNetActor
            -- CONTENT RECORDS ONLY. A levelled creature, a script spawn, a summon: all bodies
            -- built from a record everyone has. A "Generated:" record is a puppet or avatar
            -- body this engine minted -- seen here for one tick between despawnPuppet
            -- forgetting it and the engine removing it -- and naming it made every client
            -- try to build an actor from a record only this process knows.
            and not tostring(obj.recordId):lower():match('^generated:') then
            netPending[obj.id] = obj -- OT3-278: the body, so the row can be let go once it is gone
            deps.requestNetActor(obj, cellKey, inherited) -- OT3-805: the server shows it to those phases only
        end
    end
    live = addressable
    for i, obj in ipairs(live) do
        local r = keep[i]
        local id = r and r.id
        local key = r and r.key or refKeyOf(obj)
        cell.actors[key] = cell.actors[key] or { deathNo = 0 }
        local tracked = cell.actors[key]
        tracked.obj = obj
        tracked.seen = now
        tracked.netId = deps.netIdOf and deps.netIdOf(obj, id) or nil
        if r and not tracked.pose then tracked.pose = {} end -- filled again every frame, read at once by the send below

        -- OT3-1165: tagged by another cell's phase view (and not regrouped under it above), or
        -- tagged here before this cell's set ids came: held back. Sent untagged it reached every
        -- phase, and every client's copy puppeted (and teleported into view) an actor its world
        -- holds disabled.
        local home = tagHomes and deps.phaseHomeFn(obj, id) or nil
        if home ~= nil and (home ~= cellKey or not ps) then
            actors.heldBack = (actors.heldBack or 0) + 1
        elseif not ps then
            batch[#batch + 1] = actorPose(obj, r, tracked.pose)
        else
            local tagId = actorTagId(ps, tracked, obj, now)
            if tagId == 0 then
                batch[#batch + 1] = actorPose(obj, r, tracked.pose)
            elseif tagId and epoch < TAG_EPOCH_UNIT then
                tagged = tagged or {}
                local b = tagged[tagId] or {}
                tagged[tagId] = b
                b[#b + 1] = actorPose(obj, r, tracked.pose)
            end
        end

        local dead
        if r then dead = r.dead else dead = types.Actor.isDead(obj) end
        if tracked.floored then actors.stoodUp(obj, tracked) end -- finding 1977
        -- OT3-672: THE DEATH EDGE GOES BEFORE THE BARS. puppet.lua MP_Stats kills a puppet on hp 0, and
        -- with killEffectCheck = "enforce" a bystander's ActorDeath carries `mute` (OnDeath reads 0
        -- there). Sent after the stats, a bystander's engine could play the death from the bars and
        -- let a script read OnDeath a frame before the mute landed.
        -- Death edge -> ActorDeath (killedRecordId is the tally key the server counts on).
        -- Finding 2689: from the fall on, also where its pose was held back above and the first one goes out much later.
        if dead and not tracked.dead then actors.fell[obj.id] = actors.fell[obj.id] or core.getRealTime() end
        if dead and not tracked.dead and actors.bornCorpse(obj, tracked) then
            tracked.dead = true -- OT3-1464: the record's corpse: no ActorDeath, its loot seeded
            print(string.format('[mp] born corpse: %s in %s (no death edge)', tostring(obj.recordId), tostring(cellKey)))
            if deps.corpseFn then pcall(deps.corpseFn, obj) end
        elseif dead and not tracked.dead then
            tracked.dead = true
            tracked.deathNo = (tracked.deathNo or 0) + 1
            -- OT3-10: only a Respawn-flagged record may come back; the server keeps the rest dead.
            local okR, respawns = pcall(function() return obj.type.record(obj).isRespawning end)
            -- OT3-664: a runtime actor a levelled list rolled (not a summon, not a script's
            -- PlaceAt): the server paces its respawn and asks for a reroll (MP_ActorReroll).
            local lev = nil
            if not obj.contentFile and mp.isLevelledSpawn then
                local okL, isLev = pcall(mp.isLevelledSpawn, obj)
                lev = (okL and isLev == true) or nil
            end
            mp.sendEvent('ActorDeath', shared.fell(obj, {
                cellKey = cellKey,
                epoch = epoch,
                ref = actorAddr(obj) and actorAddr(obj).ref or nil,
                net = actorAddr(obj) and actorAddr(obj).net or nil,
                killerPlayerId = deps.ownIdFn(), -- holder attribution; nil-safe on the server
                deathNo = tracked.deathNo,
                killedRecordId = obj.recordId,
                respawns = (okR and respawns == true) or nil,
                lev = lev,
                -- Kill credit: every player whose hand landed a blow in the last 30 s.
                hitters = (function() local h = actors.hittersOf(obj) return #h > 0 and h or nil end)(),
            }))
            actors.forgetHits(obj)
            if deps.corpseFn then pcall(deps.corpseFn, obj) end -- #297: our copy is the loot
        elseif not dead then
            -- Revive edge (#293): a scripted Resurrect on the holder stands the actor up
            -- everywhere, and the server forgets the death so a cell entry stops re-killing it.
            if tracked.dead then
                local rk = refKeyOf(obj)
                mp.sendEvent('ActorRevive', withAddr({ cellKey = cellKey, epoch = epoch, script = actors.scriptRisen[rk] }, obj))
                actors.scriptRisen[rk] = nil
                if actors.risen[rk] then actors.risen[rk] = nil; actors.riseAtHome(obj, rk) end
                print(string.format('[mp] revive edge sent: %s in %s', tostring(obj.recordId), tostring(cellKey))) -- OT3-781
            end
            tracked.dead = false
            tracked.aliveSeen = true -- OT3-1464: its next death is a real one
        end

        -- Stats diff (0.25 s min): hp/mp/ft change or death.
        -- NOT BEFORE THE RECORD (#431): a restarted peer loads the cell alive, and its first
        -- bars for a recorded corpse (hp 57) reached every puppet a round trip before the
        -- ResyncRequest above brought the death back and killed the body (s157 in #105).
        -- Poses are harmless (a dead puppet ignores them); the bars wait for the record.
        local barStamp, gearStamp, mindStamp = nil, nil, nil
        if r then barStamp, gearStamp, mindStamp = r.bars, r.gear, r.mind elseif stampOf then barStamp, gearStamp, mindStamp = stampOf(obj) end
        if cell.recorded and (not tracked.nextStats or now >= tracked.nextStats or actors.struck[key])
            and (barStamp == nil or barStamp ~= tracked.barStamp) then
            tracked.barStamp = barStamp
            local dyn = dynSnapshot(obj)
            local fp = dyn.hp.c .. '/' .. dyn.mp.c .. '/' .. dyn.ft.c
            if fp ~= tracked.statsFp then
                tracked.statsFp = fp
                tracked.nextStats = now + STATS_MIN_INTERVAL
                local hit = takeHitPos(obj, tracked.statsHp ~= nil and dyn.hp.c < tracked.statsHp) -- OT3-1220
                tracked.statsHp, tracked.hurt = dyn.hp.c, dyn.hp.c < dyn.hp.b
                local again = tracked.barsAgain
                tracked.barsAgain = nil
                mp.sendEvent('ActorStatsDynamic',
                    withAddr(actors.blowNews(obj, tracked, { cellKey = cellKey, epoch = epoch, hp = dyn.hp, mp = dyn.mp, ft = dyn.ft, hit = hit,
                        was = tracked.hurt and actors.lastBlowBy(obj) or nil, again = again }), obj)) -- finding 1977: blowNews
            end
        end

        -- EQUIPMENT DIFF. ActorEquip has always been relayed by the server (holder-only,
        -- epoch-guarded, cell-scoped) and no client ever SENT one, so an NPC that drew a
        -- weapon, swapped armour or was disarmed looked different on every screen: whatever it
        -- happened to be wearing when that client first loaded the cell. Record ids travel, not
        -- objects -- a foreign object id means nothing here, which is the same reason the
        -- player equipment path sends ids.
        if (not tracked.nextEquip or now >= tracked.nextEquip)
            and (gearStamp == nil or gearStamp ~= tracked.gearStamp) then
            if gearStamp == nil then tracked.nextEquip = actors.nextBeat(tracked, now, 0) end
            local okEq, eq = pcall(function() return types.Actor.getEquipment(obj) end)
            if okEq and eq then
                tracked.gearStamp = gearStamp
                local slots, parts = {}, {}
                for slot, item in pairs(eq) do
                    local okr, rid = pcall(function() return item.recordId end)
                    if okr and rid then
                        rid = deps.toNet and deps.toNet(rid) or rid -- finding 905: a player-made piece
                        slots[slot] = rid
                        parts[#parts + 1] = tostring(slot) .. '=' .. rid
                    end
                end
                table.sort(parts)
                -- OT3-1652 (finding 176 follow-up): the werewolf form rides the equipment beat. A
                -- friend whose engine never ran the turning script (its journal gates it, or they
                -- came later: catchUpCell re-sends this) saw the record's man while ours was a wolf.
                -- `ww` = true while a wolf, false once only after it was one; absent = the record's form.
                local okW, wolf = pcall(function() return types.NPC.isWerewolf(obj) end)
                wolf = okW and wolf == true
                local ww = nil
                if wolf then ww = true; tracked.everWolf = true elseif tracked.everWolf then ww = false end
                local serves, byCommand = actors.servesOf(obj) -- finding 1146
                local fp = table.concat(parts, ',') .. (wolf and '|ww' or '') .. (serves and '|serves' .. serves or '') .. (byCommand and '|cmd' or '')
                if fp ~= tracked.equipFp then
                    tracked.equipFp = fp
                    if gearStamp ~= nil then tracked.nextEquip = now + EQUIP_MIN_INTERVAL end
                    mp.sendEvent('ActorEquip',
                        withAddr({ cellKey = cellKey, epoch = epoch, slots = slots, ww = ww, serves = serves, byCommand = byCommand }, obj))
                end
            end
        end
        -- Visible magic, diffed by instance on the equipment beat (#296): an add per new
        -- instance, a remove per expiry/dispel. Record ids travel in wire form.
        -- OT3-1453: a diff alone left a copy wrong for good. A client that came in late never
        -- heard the adds, and one that was away (load screen) missed the remove and kept the
        -- holder's Invisibility, drawn at alpha 0.05 while it still fought. So every send is the
        -- WHOLE visible set (`full`, each add with the time it has already run), and while the set
        -- is not empty it is sent again every FX_REFRESH_S (catchUpCell also forces one at once):
        -- the copy drops what the holder no longer names and adds what it lacks (MP_ActorEffects).
        actors.effectsBeat(tracked, obj, now, cellKey, epoch)

        -- DISPOSITION: the SHARED BASE only (OT3-278). getBaseDisposition(npc, player) ignores
        -- its player argument and reads one value off the NPC's stats; what the holder sends is
        -- that base (a world script's ModDisposition, the record value). Each client adds its
        -- own character's modifier on top (personalDisposition below), so this broadcast never
        -- overwrites a bribe. A degraded browser holder subtracts its own modifier first.
        -- Same slow beat as equipment; it moves rarely.
        -- (mindStamp -1: no NPC, so no disposition, and getBaseDisposition only threw for it.)
        if (not tracked.nextDisp or now >= tracked.nextDisp) and mindStamp ~= -1
            and (mindStamp == nil or mindStamp ~= tracked.mindStamp or tracked.mindGen ~= actors.mindGen) then
            if mindStamp == nil then tracked.nextDisp = actors.nextBeat(tracked, now, 0.6) end
            local ownPlayer = world.players[1]
            if ownPlayer and ownPlayer:isValid() then
                tracked.mindStamp, tracked.mindGen = mindStamp, actors.mindGen
                local okD, disp = pcall(function()
                    return types.NPC.getBaseDisposition(obj, ownPlayer) - actors.appliedModOf(obj)
                end)
                local ai = actors.aiSettings(obj)
                local cm = actors.combatMemory(obj) -- OT3-505
                local ap = actors.aiPackageState(obj) -- OT3-356
                local dispFp = tostring(disp) .. '|' .. aiFp(ai) .. (cm and ('|' .. cmFp(cm)) or '') .. (ap and ('|' .. apFp(ap)) or '')
                if okD and type(disp) == 'number' and dispFp ~= tracked.dispVal then
                    tracked.dispVal = dispFp
                    if mindStamp ~= nil then tracked.nextDisp = now + EQUIP_MIN_INTERVAL end
                    local body = withAddr({ cellKey = cellKey, epoch = epoch, disposition = disp, ai = ai }, obj)
                    if body then body.cm = cm; body.ap = ap end
                    mp.sendEvent('ActorDisposition', body)
                end
            end
        end

    end

    -- ACTORS THAT LEFT THIS CELL. Everything above describes actors we can still see; this
    -- is the one thing that has to be said about an actor we CANNOT. A follower who walks
    -- through a door -- or travels with you -- vanishes from `live`, so the pose stream simply
    -- stops and every other client is left with that NPC standing in the old cell forever.
    --
    -- Sent as its own event rather than by widening the pose batch: poses go out at 10 Hz and
    -- a cell change happens seconds or minutes apart, so paying for a cell key on every pose
    -- to carry a fact that almost never changes is the wrong trade.
    --
    -- COUNT 0 FOR A FRAME IS A TELEPORT, NOT A DEATH (OT3-590). A non-player teleport() zeroes
    -- the object's count until the next frame applies it (objectbindings.cpp, retry.lua), and
    -- the follower a door carries is moved from MP_PlayerCellChange -- an event handler, so
    -- this same frame's tick saw it at count 0, still in the old cell. Read as "gone", its row
    -- was dropped, and next frame, standing in the interior, it had no row here to report:
    -- no ActorCellChange, and every client kept it at the door (s117). A valid count-0 body
    -- keeps its row for TELEPORT_GRACE_S; one still at count 0 after that (an expired summon,
    -- a SetDelete) is gone as before.
    local TELEPORT_GRACE_S = 2
    for key, tracked in pairs(cell.actors) do
        if tracked.seen ~= now then
            local obj = tracked.obj
            local okZ, zero = pcall(function() return obj ~= nil and obj:isValid() and obj.count == 0 end)
            if okZ and zero and now - (tracked.zeroAt or now) < TELEPORT_GRACE_S then
                tracked.zeroAt = tracked.zeroAt or now -- mid-teleport (or going): decided later
            elseif obj and obj:isValid() and obj.count > 0 then
                tracked.zeroAt = nil
                local toCell = cellKeyOf(obj.cell)
                -- toCell == cellKey would mean it is still here and we merely missed it this
                -- pass; only a real move is worth an event.
                if toCell and toCell ~= cellKey and tracked.leftTo ~= toCell then
                    tracked.leftTo = toCell
                    local pos = obj.position
                    local body = withAddr({
                        cellKey = cellKey, epoch = epoch, toCellKey = toCell,
                        x = pos.x, y = pos.y, z = pos.z,
                    }, obj)
                    if body then body.led = actors.isLed(obj); mp.sendEvent('ActorCellChange', body) end
                    leftHome[refKeyOf(obj)] = obj -- OT3-1063 (finding 048)
                end
            else
                -- Gone entirely (unloaded or destroyed). Drop the row so a recycled key
                -- cannot inherit a stale leftTo and swallow a later, real move. A NAMED
                -- runtime actor that is gone here (a script's Disable/SetDelete, a summon
                -- expiring) is gone everywhere: every client holds a copy built from our word.
                if tracked.netId then
                    mp.sendEvent('ObjectDelete', { net = tracked.netId, cellKey = cellKey })
                end
                cell.actors[key] = nil
            end
        else
            tracked.leftTo = nil
            tracked.zeroAt = nil
        end
    end

    -- OT3-268: each variant's pose joins its [K] tag set's batch (held back without an id).
    tagged = variants.broadcast(cellKey, epoch, now, (ps and epoch < TAG_EPOCH_UNIT) and ps or nil,
        cell.recorded, actorPose, actorTagId, tagged)

    -- The wire count is a u8 (netmanager.cpp caps at 255): a bigger cell goes out as
    -- several batches or actor 256+ never moves (#271).
    for i = 1, #batch, 255 do
        mp.sendActorMoveBatch(epoch, { table.unpack(batch, i, math.min(i + 254, #batch)) })
    end
    -- OT3-267: one batch per tag set, the id in the epoch's high byte.
    if tagged then
        for tagId, b in pairs(tagged) do
            local tagEpoch = epoch + tagId * TAG_EPOCH_UNIT
            for i = 1, #b, 255 do
                mp.sendActorMoveBatch(tagEpoch, { table.unpack(b, i, math.min(i + 254, #b)) })
            end
        end
    end
end

-- OT3-278 (state F8): WHAT A SCRIPT DID TO AN NPC'S AI, IN THE SNAPSHOT. A SetFight/SetAlarm/
-- SetHello, an AITravel, a curse an NPC is under lived only in this engine, so a peer restart or a
-- cell going dormant made a hostile quest NPC friendly again, stopped one walking to its post and
-- cured a paralysed enemy. Only DELTAS ride: the AI settings that differ from what this engine saw
-- first (the record's, on a fresh load -- the grant seeds it BEFORE applying a snapshot), a travel
-- a script gave (companion.lua's non-initial report) that is not reached yet, and the timed effects
-- still running for a while. Follows of players already persist (CellDoc.follows); a fight with a
-- player is not restored (in-flight combat ends, a restored Fight re-aggroes on its own).
local SNAP_AI = { 'fight', 'flee', 'alarm', 'hello' }
local aiBaseSeen = {}   -- refKey -> { fight=, flee=, alarm=, hello= } first seen by this engine
local holderTravel = {} -- refKey -> { x, y, z }: a script-given destination (noteTravel, holder side)
actors._aiBaseSeen, actors._holderTravel = aiBaseSeen, holderTravel -- test handles
local SNAP_FX_MAX, SNAP_FX_MIN_LEFT = 8, 5
-- Finding 2764: A DRAIN IS NOT A WOUND. The bar is saved as it stands, with what a running Drain or Fortify holds of it. Put
-- back in two steps (the bar by the actor's own script, the effect from here) the order hung on whether the actor was awake:
-- asleep the bar came first, and the points went twice. Now one event carries both, each effect with what it holds, and the
-- actor's own script takes them in their order (shared.putBack). Such an effect is saved to its last second.
local BAR_FX = { drainhealth = 'hp', drainmagicka = 'mp', drainfatigue = 'ft', fortifyhealth = 'hp', fortifymagicka = 'mp', fortifyfatigue = 'ft' }
function actors.effectsToPutBack(fx)
    local out = {}
    for i, f in ipairs(type(fx) == 'table' and fx or {}) do
        if i > SNAP_FX_MAX then break end
        if type(f) == 'table' and type(f.id) == 'string' and type(f.effects) == 'table' and #f.effects > 0 then
            local magnitudes, holds = {}, {}
            local names, ok, effects = type(f.names) == 'table' and f.names or nil, false, nil
            -- saved before the names were: by the record, which knows no potion and no ingredient
            if not names then ok, effects = pcall(function() return require('scripts.mp.combat').recordEffectsOf(f.id) end) end
            for k, ix in ipairs(f.effects) do
                local m = type(f.mags) == 'table' and f.mags[k] or nil
                if type(m) == 'number' and m >= 0 then
                    magnitudes[ix] = m
                    pcall(function()
                        local id = names and tostring(names[k]) or ok and string.lower(tostring(effects[ix + 1].id)) or ''
                        if BAR_FX[id] then holds[#holds + 1] = { bar = BAR_FX[id], drain = id:sub(1, 5) == 'drain', n = m } end
                    end)
                end
            end
            out[#out + 1] = { id = f.id, effects = f.effects, magnitudes = magnitudes, holds = holds,
                elapsed = type(f.elapsed) == 'number' and math.max(0, f.elapsed) or 0 }
        end
    end
    return #out > 0 and out or nil
end
local function readAi(obj)
    local out = {}
    local ok = pcall(function()
        for _, k in ipairs(SNAP_AI) do out[k] = types.Actor.stats.ai[k](obj).base end
    end)
    return ok and out or nil
end
function actors.seedAiBase(obj)
    local key = refKeyOf(obj)
    if key and aiBaseSeen[key] == nil then aiBaseSeen[key] = readAi(obj) or false end
end
local function aiDelta(obj)
    local key = refKeyOf(obj)
    if not key then return nil end
    actors.seedAiBase(obj)
    local base, cur = aiBaseSeen[key], readAi(obj)
    if not base or not cur then return nil end
    local out, any = {}, false
    for _, k in ipairs(SNAP_AI) do
        if cur[k] ~= nil and cur[k] ~= base[k] then out[k] = cur[k]; any = true end
    end
    return any and out or nil
end
local function travelDelta(obj)
    local key = refKeyOf(obj)
    local t = key and holderTravel[key]
    if not t then return nil end
    local ok, d = pcall(function() return (obj.position - util.vector3(t.x, t.y, t.z)):length() end)
    if ok and d < 150 then holderTravel[key] = nil; return nil end -- arrived: the order is spent
    return { x = t.x, y = t.y, z = t.z }
end
local function effectsDelta(obj)
    local out = {}
    pcall(function()
        for _, sp in pairs(types.Actor.activeSpells(obj)) do
            if #out >= SNAP_FX_MAX then break end
            if sp.temporary and not sp.fromEquipment and type(sp.id) == 'string' then
                local idx, mags, elapsed, live = {}, {}, 0, false
                local names, holds = {}, false -- finding 2764: which of them hold points of a bar
                for _, e in ipairs(sp.effects or {}) do
                    local d, left = e.duration, e.durationLeft
                    if e.index ~= nil and type(d) == 'number' and type(left) == 'number' and d > 0 then
                        if left > SNAP_FX_MIN_LEFT or left > 0 and BAR_FX[string.lower(tostring(e.id))] then live = true end
                        elapsed = math.max(elapsed, d - left)
                        idx[#idx + 1] = e.index
                        mags[#idx] = type(e.magnitudeThisFrame) == 'number' and e.magnitudeThisFrame or -1
                        names[#idx] = string.lower(tostring(e.id))
                        holds = holds or BAR_FX[names[#idx]] ~= nil
                    end
                end
                if live then out[#out + 1] = { id = sp.id, effects = idx, mags = mags, elapsed = math.floor(elapsed + 0.5),
                    names = holds and names or nil } end
            end
        end
    end)
    return #out > 0 and out or nil
end
actors._aiDelta, actors._travelDelta, actors._effectsDelta = aiDelta, travelDelta, effectsDelta -- test handles
actors._actorPose = actorPose

-- ...and back onto the actor on a grant, before the engine's AI has run on it for long.
local function applyScriptState(obj, a)
    if type(a.travel) == 'table' and type(a.travel.x) == 'number' then
        local key = refKeyOf(obj)
        if key then holderTravel[key] = { x = a.travel.x, y = a.travel.y or 0, z = a.travel.z or 0 } end
        pcall(function()
            obj:sendEvent('StartAIPackage', { type = 'Travel',
                destPosition = util.vector3(a.travel.x, a.travel.y or 0, a.travel.z or 0) })
        end)
    end
end
actors._applyScriptState = applyScriptState -- test handle

-- `live`: the cell's actors, from the caller's ONE scan (finding 612). It looked them up itself, and
-- that scan goes over every actor of every held cell: once per cell, all in one frame.
-- Finding 521: { x, y, z } of the spot an actor wanders around, nil for one that does not.
function actors.homeOf(obj)
    if not mp.wanderHome then return nil end
    local ok, x, y, z = pcall(mp.wanderHome, obj)
    return ok and x and { x = math.floor(x + 0.5), y = math.floor(y + 0.5), z = math.floor(z + 0.5) } or nil
end
local function snapshotCell(cellKey, epoch, live)
    local snapActors = {}
    local ownPlayer = world.players[1]
    for _, obj in ipairs(live) do
        local dyn = dynSnapshot(obj)
        local addr = actorAddr(obj)
        -- Disposition rides in the snapshot: persuaded, bribed or threatened is a fact about
        -- the NPC that a fresh holder (a restarted peer) must inherit, not re-roll from the record.
        local disp = nil
        if ownPlayer and ownPlayer:isValid() and types.NPC.objectIsInstance(obj) then
            pcall(function() disp = types.NPC.getBaseDisposition(obj, ownPlayer) - actors.appliedModOf(obj) end)
        end
        local at = actors.voidheal.saved(refKeyOf(obj), obj.position, cellKey) -- findings 519, 677
        if addr and not variants.isVariant(obj) then snapActors[#snapActors + 1] = { -- OT3-268: runtime, re-sent by the server
            ref = addr.ref, net = addr.net,
            x = at.x, y = at.y, z = at.z,
            rotZ = obj.rotation:getYaw(),
            hp = dyn.hp, mp = dyn.mp, ft = dyn.ft,
            dead = types.Actor.isDead(obj),
            disp = disp,
            -- OT3-278 (state F8): deltas only, nil (absent) for an untouched actor.
            ai = aiDelta(obj), travel = travelDelta(obj), fx = effectsDelta(obj),
            wander = actors.homeOf(obj),
        } end
    end
    actors.keepWaiting(cellKey, live, snapActors) -- finding 862
    mp.sendEvent('ActorSnapshot', { cellKey = cellKey, epoch = epoch, actors = snapActors, copies = variants.snapshot(cellKey) })
end

-- --------------------------------------------------------------- non-holder puppets

-- Finding 2598: does the cell's record say that its own script raised this one, after the death this page showed? Whoever left the place after a
-- death and comes back is sent no ActorRevive: stood up as somebody forgotten, her count of her deaths went back to 0 (Raven Rock's spriggans).
function actors.raisedByScript(cellKey, key)
    local rec = lastRecord[cellKey]
    if not rec or type(rec.raised) ~= 'table' or rec.at < (netDeadAt[key] or 0) then return false end
    for _, wireKey in ipairs(rec.raised) do
        local ok, o = pcall(actors.objOfWireKey, wireKey)
        local okv, same = pcall(function() return ok and o ~= nil and o:isValid() and refKeyOf(o) == key end)
        if okv and same then return true end
    end
    return false
end

-- OT3-839: a puppet dead here by the network's word whose cell's last record (state send),
-- composed after that death, leaves it out: the world forgot it, so it stands up here.
local function standIfForgotten(cellKey, key, obj)
    local rec = lastRecord[cellKey]
    local d = netDeadAt[key]
    if not rec or not d or held[cellKey] or rec.listed[key] or not puppetActors[key] then return false end
    if rec.at - d <= STATS_REVIVE_GUARD_S then return false end -- the death came after (or with) the record
    local okv, isVar = pcall(variants.isVariant, obj)
    if okv and isVar then return false end -- OT3-268: a phase copy's death is no row in the record
    local okd, dead = pcall(types.Actor.isDead, obj)
    if not (okd and dead) then netDeadAt[key] = nil; return false end
    if actors.riseWaits(key) then return false end
    print(string.format('[mp] actor %s dead here, death forgotten by the record of %s: stood up', tostring(obj.recordId), tostring(cellKey)))
    actors.reviveLocal(obj, actors.raisedByScript(cellKey, key))
    return true
end
actors._standIfForgotten = standIfForgotten -- test handle

local function attachActorPuppets(cellKey, only)
    for _, obj in ipairs(only or cellActors(cellKey)) do
        local key = refKeyOf(obj)
        -- A stale row (the object it named was removed -- a named runtime actor deleted, a
        -- corpse disposed -- and the engine reused the slot) must not block the new actor.
        local have = puppetActors[key]
        if have then
            local okv, same = pcall(function() return have.obj:isValid() and have.obj.id == obj.id end)
            if not (okv and same) then have = nil end
        end
        if not have and not actors.fightsFromHere(obj, cellKey) then
            local ok = pcall(function()
                obj:addScript('scripts/mp/puppet.lua', { actorKey = key })
            end)
            if ok then
                puppetActors[key] = { obj = obj, cellKey = actors.cellKeyFor(key, obj) }
                actors.dropRelayedFx(key, obj) -- OT3-1453: the holder re-sends what still holds
                -- Died before we got here: the world says so; the body must agree.
                if pendingDeaths[key] then
                    pendingDeaths[key] = nil
                    killRecorded1(obj, key) -- OT3-616: no OnDeath for a death we were not shown
                else
                    -- OT3-839: the record came before the puppet (a cached cell walked back into).
                    standIfForgotten(puppetActors[key].cellKey, key, obj)
                end
            end
        end
        actors.premarked[key] = nil -- puppet.lua marks it now (or the attach failed: the next sweep retries)
    end
    if not only then actors.premarkDisabled(cellKey) end
end

-- Finding 1499: a script has switched somebody on whom the registry marked beforehand (premarkDisabled). A blow on them does
-- nothing here (finding 1466) and is told to nobody before they have their script: they get it now, not at the next sweep.
function actors.onActorActive(obj)
    if next(actors.premarked) == nil then return end
    local p = actors.premarked[refKeyOf(obj)]
    if p and obj.enabled ~= false then attachActorPuppets(p.cellKey, { obj }) end
end

-- Finding 1493: A KEPT DEATH IS NOT KEPT FOR EVER. It waited for the next pose of the body (or for us to stand in its cell):
-- one a script had sent into the cell beside us and killed there gets none (its copy on the simulator is taken away), and
-- stood there alive. After PENDING_DEATH_S without a pose it dies all the same. And a later record of its cell that leaves
-- the death out has forgotten it (noteCellDeaths): kept, it struck somebody who had come back to life down at their next pose.
actors.PENDING_DEATH_S = 3
function actors.keepDeath(key, obj, cellKey)
    pendingDeaths[key] = { obj = obj, at = core.getRealTime(), cellKey = cellKey }
end
function actors.keptDeathsTick(ownCell)
    local now = core.getRealTime()
    for key, d in pairs(pendingDeaths) do
        local ok, at = pcall(function() return d.obj:isValid() and d.obj.enabled ~= false and cellKeyOf(d.obj.cell) or nil end)
        -- Finding 3847: the server names the holder of our own cell alone (authority.ts onEnter); who runs that one runs the cells beside it.
        local holder = ok and at and (holderOfCell[at] or holderOfCell[ownCell])
        if holder and now - d.at > actors.PENDING_DEATH_S and holder ~= deps.ownIdFn() and not held[at] and shared.cellsVisible(ownCell, at) then
            attachActorPuppets(at, { d.obj })
        end
    end
end

-- `degraded`: the peer is gone (holder lost), not a departure -- the puppet keeps its script
-- and hit intercept so outage swings cancel (backlog 328, puppet.lua MP_Detach).
local function detachActorPuppetsInCell(cellKey, degraded)
    actors.unpremark(cellKey)
    for key, p in pairs(puppetActors) do
        if p.cellKey == cellKey then recordedDead[key], killedAt[key] = nil, nil end -- OT3-781: the next visit's record decides
        if p.cellKey == cellKey and p.obj:isValid() then
            -- Only signal: the puppet re-enables AI and removes ITSELF (see puppet.lua's
            -- MP_Detach). Removing the script from here raced the queued event and left
            -- mDisableAI stuck on, freezing the cell's NPCs on every peer restart.
            actors.dropRelayedFx(key, p.obj) -- OT3-1453: nobody sends its remove once we are gone
            pcall(function() p.obj:sendEvent('MP_Detach', { degraded = degraded == true }) end)
            puppetActors[key] = nil
        end
    end
end

local function resolveRefKey(key)
    -- puppet keys are "o:<obj.id>"; scan active actors for the match (cheap, cell-sized).
    local id = key:match('^o:(.+)$')
    if not id then return nil end
    for _, obj in ipairs(world.activeActors) do
        if obj.id == id then return obj end
    end
    return nil
end

-- --------------------------------------------------------------- appliers

actors.handlers = {}

-- OT3-267: the tag-set ids of a phased cell's batches (see broadcastCell); empty = unphased.
actors.handlers.MP_ActorPhaseSets = function(data)
    if type(data) ~= 'table' or type(data.cellKey) ~= 'string' then return end
    phaseGen = phaseGen + 1
    if type(data.sets) == 'table' and next(data.sets) ~= nil then
        phaseSets[data.cellKey] = { sets = data.sets, gen = phaseGen }
    else
        phaseSets[data.cellKey] = nil
    end
    -- OT3-829: tell the server this cell's phases are in force here (the WorldCellState came just
    -- before on the same socket, so it is applied too): it holds a newly phased viewer's actor
    -- frames until this echo, since what we streamed before was simulated without their phase.
    if type(data.gen) == 'number' then
        mp.sendEvent('ActorPhaseSetsApplied', { cellKey = data.cellKey, gen = data.gen })
    end
end

-- Finding 862: WHAT THE GRANT SAYS WAITS FOR THE ACTOR. SimAnchors only ASKS for a cell; the grant comes
-- in the same frame, and on a peer that has never had the cell (every cell, after a restart) no ref in it
-- resolves yet. The places, bars, moods and effects the server had kept were dropped, and so were the
-- follow claims and running fights said right after the grant: an enemy two blows from death was whole
-- again on its spot, a companion stood still. The next 5 s snapshot, of a cell with nobody in it, then
-- overwrote the server's copy too. Each such word is kept with the held cell until the actor is active
-- here (its scripts exist from then on; an event sent before is ignored), and until then every
-- snapshot of the cell says it again. held[cellKey].waiting: object id -> { snap, carried, travel, follow, combat }.
function actors.scriptsUp(obj)
    local ok, up = pcall(function() return obj:hasScript('scripts/mp/companion.lua') end)
    return not ok or up ~= false
end
-- Finding 2001: is the body here, with its scripts and with what the server had kept for it? An order said earlier is not heard,
-- or undone in the same tick by the bars and the mood of that snapshot (applyWaiting comes after heldOrdersTick).
function actors.standsHere(data)
    local obj = actorOf(data)
    if not obj then return false end
    local ok, on = pcall(actors.readEnabled, obj)
    if ok and on == false then -- disabled: nothing will be put on it, unless the word to switch it on came just before
        local okO, comes = pcall(function() return require('scripts.mp.objects').comesOn(obj) end)
        return not (okO and comes) -- finding 2157
    end
    local cell = held[data.cellKey or '']
    return actors.scriptsUp(obj) and not (cell and cell.waiting and cell.waiting[obj.id])
end
function actors.awaitActor(cellKey, addr, what, value)
    local cell = mp.isSystem() and held[cellKey or ''] or nil
    if not cell or addr.ref == nil or addr.vphase ~= nil then return false end
    local ok, id = pcall(function() return addr.ref.id end)
    if not ok or type(id) ~= 'string' then return false end
    cell.waiting = cell.waiting or {}
    cell.waiting[id] = cell.waiting[id] or {}
    cell.waiting[id][what] = value
    return true
end
-- Bars, the script-set Fight/Flee/Alarm/Hello, travel, timed effects and disposition of a snapshot entry.
function actors.applyEntryState(obj, a)
    -- OT3-278 (state F8): what this engine loaded, before the snapshot overwrites it, is the
    -- base the next snapshot's deltas are measured against.
    actors.seedAiBase(obj)
    -- Self-gated write: the actor's own script (companion.lua mpSetStats) applies it.
    -- `ai` (OT3-278 state F8): the script-set Fight/Flee/Alarm/Hello, written by the same
    -- Self-gated setter ActorDisposition uses.
    -- `fx`: the effects it was under, after the bars (finding 2764).
    pcall(function() obj:sendEvent('mpSetStats', { hp = a.hp, mp = a.mp, ft = a.ft, fx = actors.effectsToPutBack(a.fx),
        ai = type(a.ai) == 'table' and a.ai or nil }) end)
    applyScriptState(obj, a)
    -- Finding 521: before its first AI step here, which would make the pose it was saved at its home:
    -- a guard went up to three times its distance from its post in ten starts of the peer.
    local home = a.wander
    if mp.setWanderHome and type(home) == 'table' and type(home.x) == 'number' and type(home.y) == 'number' and type(home.z) == 'number' then
        pcall(mp.setWanderHome, obj, home.x, home.y, home.z)
    end
    if type(a.disp) == 'number' then
        local ownPlayer = world.players[1]
        if ownPlayer and ownPlayer:isValid() then
            pcall(function() types.NPC.setBaseDisposition(obj, ownPlayer, a.disp) end)
        end
    end
end
function actors.applyEntryPose(obj, a, cellKey)
    local cellArg = obj.cell and not obj.cell.isExterior and obj.cell.name or ''
    -- OT3-903: never back under its own spot -- a fall the 5 s snapshot folded in before
    -- placeheal's second check put the body back into the sea at every later grant.
    local to, opts = actors.grantPose(obj, a, cellKey)
    actors.noteNpcMove(obj, 'grant', to) -- no cell argument: judged above, not again
    retry.teleport(obj, cellArg, util.vector3(to.x, to.y, to.z), nil, opts)
end
-- The actors of a held cell that just became active here and that something waits for. The teleport and
-- the bars land a frame later: until then the actor is neither streamed nor in a snapshot (settling).
actors.SETTLE_FRAMES = 3
function actors.applyWaiting(cellKey, cell, live, frame)
    local here, dying = {}, {}
    for _, obj in ipairs(live) do if cell.waiting[obj.id] then here[#here + 1] = obj end end
    -- One that died after its last snapshot: the record has its death (killRecorded, this same tick). It
    -- lies where it was last seen, and the health in the snapshot must not stand it up again.
    for _, wireKey in ipairs(cell.deathKeys or {}) do
        local ok, obj = pcall(actors.objOfWireKey, wireKey)
        if ok and obj then dying[obj.id] = true end
    end
    for _, obj in ipairs(here) do guard.entry('actors.applyWaiting', function()
        local w = cell.waiting[obj.id]
        cell.waiting[obj.id] = nil
        if w.snap and not types.Actor.isDead(obj) then
            cell.settling = cell.settling or {}
            cell.settling[obj.id] = { till = frame + actors.SETTLE_FRAMES, snap = w.snap }
            if not w.carried then actors.applyEntryPose(obj, w.snap, cellKey) end
            if not dying[obj.id] then actors.applyEntryState(obj, w.snap) end
        end
        for _, what in ipairs({ 'travel', 'follow', 'combat', 'hold' }) do
            if w[what] then actors.handlers.MP_ActorAI(w[what]) end
        end
    end) end
    if #here > 0 then print('[mp] ' .. #here .. ' actors of ' .. tostring(cellKey) .. ' stand as the server had them') end
    if next(cell.waiting) == nil then cell.waiting = nil end
end
function actors.withoutSettling(cell, live, frame)
    for id, e in pairs(cell.settling) do if frame >= e.till then cell.settling[id] = nil end end
    if next(cell.settling) == nil then cell.settling = nil; return live end
    local out = {}
    for _, obj in ipairs(live or {}) do if not cell.settling[obj.id] then out[#out + 1] = obj end end
    return out
end
-- A snapshot of a held cell says again what still waits, and the corpses of a cell not loaded yet.
function actors.keepWaiting(cellKey, live, out)
    local cell = held[cellKey]
    if not (cell and (cell.waiting or cell.settling or (cell.deadSnap and #live == 0))) then return end
    local have = {}
    for _, obj in ipairs(live) do have[obj.id] = true end
    for _, list in ipairs({ cell.waiting or {}, cell.settling or {} }) do
        for id, w in pairs(list) do if w.snap and not have[id] then
            local row = {}
            for k, v in pairs(w.snap) do if k ~= 'home' then row[k] = v end end -- `home` is the server's to say
            out[#out + 1] = row
        end end
    end
    if #live == 0 then for _, a in ipairs(cell.deadSnap or {}) do out[#out + 1] = a end end
end

actors.handlers.MP_ActorAuthorityGrant = function(data)
    local cellKey = data.cellKey
    if not cellKey then return end
    -- ONLY THE SIM PEER IS EVER GRANTED (server authority.ts: canSimulate = system only), so
    -- this and Revoke below run on the peer alone; a browser client only ever sees Info.
    -- There is no human holder and no handoff between clients -- the "previous holder" a
    -- snapshot comes from is this same peer's earlier life, or the cell doc.
    -- Becoming holder: detach any puppets we had on these actors, apply the snapshot, and
    -- the engine's own AI resumes (mDisableAI cleared by MP_Detach).
    detachActorPuppetsInCell(cellKey)
    holderOfCell[cellKey] = deps.ownIdFn()
    held[cellKey] = { epoch = data.epoch or 0, actors = {}, at = core.getRealTime() } -- at: OT3-890's hold age
    mp.sendEvent('ResyncRequest', { cellKey = cellKey }) -- doors, locks, the dead (see broadcastCell)
    if deps.posesAgainFn then deps.posesAgainFn(cellKey) end -- finding 817
    -- Apply the handoff snapshot: teleport actors to their last authoritative pose + stats.
    local snap = data.snapshot and data.snapshot.actors or {}
    if type(snap) ~= 'table' then snap = {} end
    -- OT3-278: each entry isolated, and one with a coordinate missing is skipped whole (it
    -- threw half-way: an actor teleported but given no stats, every later entry lost).
    for _, a in ipairs(snap) do guard.entry('ActorAuthorityGrant.snapshot', function()
        -- A dead entry stays where the death left it: teleport + hp 0 here re-killed every
        -- respawned guard at each re-anchor. WorldCellState -> noteCellDeaths re-asserts a
        -- death that still stands (#287).
        if type(a) ~= 'table' or type(a.x) ~= 'number' or type(a.y) ~= 'number' or type(a.z) ~= 'number' then return end
        -- OT3-1063 (finding 048): `home`, the server's word that this actor stands here AWAY from the
        -- cell the content files load it in. This engine may still have it there, unmoved (a
        -- restarted peer loads every actor at its placement): its home store is loaded so the ref
        -- resolves, and it is carried into this cell (a dead one too: the record's death row then
        -- finds its body here).
        if type(a.home) == 'string' and actors.awayEntry(a, cellKey) then return end
        if a.dead then -- finding 448: where the corpse lay, for a death the record still has (killHeld)
            local h = held[cellKey]
            h.deadSnap = h.deadSnap or {}
            h.deadSnap[#h.deadSnap + 1] = a
        end
        local obj = (not a.dead) and actorOf(a) or nil
        if not a.dead and not (obj and actors.scriptsUp(obj)) and actors.awaitActor(cellKey, a, 'snap', a) then return end -- finding 862
        if obj then
            actors.applyEntryPose(obj, a, cellKey)
            actors.applyEntryState(obj, a)
        end
    end) end
    print('[mp] actor authority GRANTED for ' .. cellKey .. ' epoch ' .. tostring(data.epoch))
end

-- OT3-1063 (finding 048): AN ACTOR AWAY FROM ITS HOME CELL IS WHERE THE WORLD FILED IT.
-- The engine loads every content actor at its content placement. One the world has moved (a
-- companion its player took into a dungeon, a trader that wandered over a border) is somewhere
-- else, and every engine that loads it fresh -- a restarted peer, a friend's client that was not
-- there when it crossed -- had it back home: alive if it died away, standing on its spot while the
-- holder streamed it somewhere else (poses for a copy in another cell are dropped, OT3-840). The
-- server now files where it is (CellDoc awayActors under the home cell, visitors under the cell it
-- stands in) and says so in the grant (`home` on a snapshot entry) and in each cell state
-- (objects.lua `away`, `visitors`). Only a copy this engine has at home, unmoved, is carried: one it
-- moved itself is the holder's to correct (its crossings are relayed as ActorCellChange).
local AT_HOME_REACH = 256 -- a fresh copy stands on its spot; a peer's AI may walk it a little first
function actors.atContentHome(obj)
    if not obj then return false end
    local okV, valid = pcall(function() return obj:isValid() and obj.count > 0 end)
    if not (okV and valid) or leftHome[refKeyOf(obj)] or retry.pendingTeleport(obj) then return false end
    local ok, home = pcall(function()
        local c, sc, p, sp = obj.cell, obj.startingCell, obj.position, obj.startingPosition
        if not (c and sc and p and sp) or sc ~= c then return false end
        return (p.x - sp.x) ^ 2 + (p.y - sp.y) ^ 2 + (p.z - sp.z) ^ 2 <= AT_HOME_REACH * AT_HOME_REACH
    end)
    return ok and home == true
end
-- Carries `obj` (at home, unmoved) into `cellKey` at the pose `m` ({x,y,z,rotZ}); `why` names
-- the source in the line. The move is this engine's from now on (leftHome).
function actors.carryAway(obj, cellKey, m, why)
    local key = refKeyOf(obj)
    leftHome[key] = obj
    local cellArg = tostring(cellKey):match('^%-?%d+,%-?%d+$') and '' or cellKey
    local to = util.vector3(m.x, m.y, m.z)
    actors.noteNpcMove(obj, why, to, cellArg)
    print(string.format('[mp] actor %s (%s) is away from its home %s: carried into %s (%s)', tostring(obj.recordId),
        key, tostring(shared.cellKeyOf(obj.cell)), tostring(cellKey), tostring(why)))
    return retry.teleport(obj, cellArg, to, nil, { rotation = util.transform.rotateZ(tonumber(m.rotZ) or 0) })
end
-- A grant snapshot entry with `home`: true when it was handled here (carried, stats applied).
function actors.awayEntry(a, cellKey)
    local obj = actorOf(a)
    if not obj then variants.loadCellStore(a.home); obj = actorOf(a) end
    if not (obj and actors.atContentHome(obj)) then return false end
    actors.carryAway(obj, cellKey, a, 'grant away')
    if a.dead then return true end -- the cell's death row kills it where it now stands
    if not actors.scriptsUp(obj) and actors.awaitActor(cellKey, a, 'snap', a) then -- finding 862: placed; its bars wait
        actors.awaitActor(cellKey, a, 'carried', true)
        return true
    end
    actors.applyEntryState(obj, a)
    return true
end
actors._leftHome = function(key) return leftHome[key] ~= nil end -- test handle

-- OT3-501 CLUSTER HANDOVER, the peer's two small parts (server.ts runClusterActions).
-- SimPrepare {cells}: this peer is about to be granted these cells (they arrive in its anchors
-- this pass); say when they are loaded, so the server freezes the old holder no earlier. A cell
-- counts as loaded once one of its actors is active here; a cell with none is never reported
-- and the server's load timeout covers it.
actors.handlers.MP_SimPrepare = function(data)
    if type(data) ~= 'table' or type(data.cells) ~= 'table' then return end
    pendingLoad = {}
    for _, ck in ipairs(data.cells) do
        if type(ck) == 'string' then pendingLoad[ck] = true end
    end
end

function actors.reportLoaded()
    local byCell = actorsByCell()
    local done = {}
    for ck in pairs(pendingLoad) do
        if byCell[ck] and #byCell[ck] > 0 then done[#done + 1] = ck end
    end
    if #done == 0 then return end
    for _, ck in ipairs(done) do pendingLoad[ck] = nil end
    table.sort(done)
    mp.sendEvent('CellsLoaded', { cells = done })
end

-- SimFreeze {cells}: these cells are about to be handed to another peer; snapshot the ones held
-- here NOW (the periodic one may be 5 s old), so the next holder starts where they stand.
actors.handlers.MP_SimFreeze = function(data)
    if type(data) ~= 'table' or type(data.cells) ~= 'table' then return end
    local byCell = actorsByCell()
    for _, ck in ipairs(data.cells) do
        local cell = type(ck) == 'string' and held[ck] or nil
        if cell then guard.entry('actors.snapshotCell', snapshotCell, ck, cell.epoch, byCell[ck] or {}) end
    end
end

-- OT3-1063 (finding 068): A COMPANION CARRIED OUT OF A CELL ITS HOLDER JUST LEFT. The server revokes
-- an interior the moment the peer's avatar walks out of it (nobody else is inside), but the avatar's
-- followers cross on its landing (global.lua onLanded), a frame or more later: the cell's rows were
-- gone with the authority, so the follower's ActorCellChange was never said. The world kept it filed
-- in the house (finding 048's away and visitor rows), every client kept its copy indoors, and the
-- street's poses for it were dropped (OT3-840): the companion did not follow its player back out
-- (s1337), and a friend's copy stood frozen in the house (s1338). The left cell's rows stay for
-- DEPART_GRACE_S after the revoke, and an actor that turns up in another cell meanwhile is reported
-- under the epoch it was held with (the server takes that from the cell's last holder for the same
-- grace: worldstate.ts DEPART_GRACE_MS). Nothing else is said for those rows.
actors.DEPART_GRACE_S = 5 -- a cold exterior load may defer the landing (global.lua onLanded)
actors.departing = {} -- cellKey -> { epoch, actors, untilT }
function actors.departTick(now)
    for cellKey, d in pairs(actors.departing) do
        if held[cellKey] or now > d.untilT then
            actors.departing[cellKey] = nil
        else
            for key, tracked in pairs(d.actors) do
                local obj = tracked.obj
                local ok, toCell, pos = pcall(function()
                    if obj and obj:isValid() and obj.count > 0 then return cellKeyOf(obj.cell), obj.position end
                end)
                if ok and toCell and pos and toCell ~= cellKey and tracked.leftTo ~= toCell then
                    tracked.leftTo = toCell
                    local body = withAddr({
                        cellKey = cellKey, epoch = d.epoch, toCellKey = toCell,
                        x = pos.x, y = pos.y, z = pos.z,
                    }, obj)
                    if body then body.led = actors.isLed(obj); mp.sendEvent('ActorCellChange', body) end
                    leftHome[refKeyOf(obj)] = obj -- OT3-1063 (finding 048)
                    d.actors[key] = nil
                end
            end
        end
    end
end

actors.handlers.MP_ActorAuthorityRevoke = function(data)
    local cellKey = data.cellKey
    if not cellKey or not held[cellKey] then return end
    local was = held[cellKey]
    held[cellKey] = nil
    actors.departing[cellKey] = { epoch = was.epoch, actors = was.actors, untilT = core.getRealTime() + actors.DEPART_GRACE_S }
    variants.cellLeft(cellKey, was.epoch, core.getRealTime() + actors.DEPART_GRACE_S) -- finding 2104
    -- The peer walked its avatar out of a cell it still occupies via another anchor; the
    -- server re-grants at once (there is nobody else to hand it to). Attach in the gap.
    attachActorPuppets(cellKey)
    print('[mp] actor authority REVOKED for ' .. cellKey)
end

actors.handlers.MP_ActorAuthorityInfo = function(data)
    if data.cellKey then
        -- HOLDER LOST (peer gone): the server sends this with no holderId. Clear the mirror
        -- and DETACH this cell's actor puppets so their AI re-enables and the client
        -- simulates them locally (degraded mode). Detach is correct here -- this is loss,
        -- not a handoff to another holder -- and local AI is the only fallback with no peer.
        -- LOSING IT ANYWHERE IS LOSING IT EVERYWHERE (#295). The peer is the only holder, so
        -- a lost holder means the peer is gone, and the puppets it drove in the neighbouring
        -- cells (attached off ActorMoveBatch, never Info'd, so absent from the mirror) are
        -- frozen too. Clear the whole mirror and detach every puppet; a live holder
        -- re-attaches them on its next pose, which is the path a late attach already takes.
        if data.holderId == nil then
            -- Every cell, degraded (#328): the puppets keep their script armed so an outage
            -- swing still cancels; the whole mirror clears (#295).
            for key in pairs(held) do detachActorPuppetsInCell(key, true) end
            actors.unpremark(nil)
            for key, p in pairs(puppetActors) do
                actors.dropRelayedFx(key, p.obj) -- OT3-1453
                if p.obj:isValid() then pcall(function() p.obj:sendEvent('MP_Detach', { degraded = true }) end) end
                puppetActors[key] = nil
            end
            held = {}
            holderOfCell = {}
            infoEpoch = {}
            return
        end
        holderOfCell[data.cellKey] = data.holderId
        -- M5 needs the LIVE epoch to address actor targets, and a non-holder only ever sees Info.
        infoEpoch[data.cellKey] = data.epoch
        -- A cell we're in already has a holder: puppet its actors.
        if data.holderId ~= deps.ownIdFn() then
            attachActorPuppets(data.cellKey)
        end
    end
end

-- Finding 1406: a pose reaches its copy in the frame it came in. An event a global script sends is handled a
-- frame later, and at 10 fps that is another tenth of a second before a copy hears that its NPC has stopped.
-- A body that got its script just now (`known` false) takes the ordinary way: the engine attaches it first.
function actors.sendPose(obj, e, known)
    if not (known and mp.sendPose and mp.sendPose(obj, e)) then obj:sendEvent('MP_Pose', e) end
end

-- OT3-3714: WHO SERVES SOMEBODY THAT IS NOT SHOWN RESTS. In a full square the summons, pack animals and companions of the
-- strangers beyond the cap are not drawn (OT3-3383), but each of them walked, moved its legs and ran its script here all the same,
-- twenty poses a second, and nothing bounds how many they are. The engine lets them stand (mwmechanics/actors.cpp); here
-- their poses stop. The newest is kept and set down, once, when they are to be seen again.
actors.offStage = { ids = nil, of = {}, last = {}, told = 0 } -- the players not shown; key -> { id = whom it serves, obj }; key -> the pose kept
function actors.restsUnseen(key, e)
    local o = actors.offStage
    local of = o and o.ids and o.of[key]
    if not (of and o.ids[of.id]) then return false end
    o.last[key] = e
    return true
end
function actors.seenAgain(key)
    local o = actors.offStage
    local e, row = o.last[key], puppetActors[key]
    o.last[key] = nil
    if not (e and row) then return end
    e.t, e.afresh = core.getRealTime(), true -- set down there, not walked there (puppet.lua MP_Pose)
    pcall(actors.sendPose, row.obj, e, true)
end
-- `ids`: every player who is too many to be shown here (global.lua MP_ServantsUnshown); none: everybody is shown.
function actors.setUnshown(ids)
    local o, set = actors.offStage, nil
    for _, id in ipairs(ids) do set = set or {}; set[id] = true end
    o.ids = set
    for key in pairs(o.last) do
        local of = o.of[key]
        if not (set and of and set[of.id]) then actors.seenAgain(key) end
    end
end
-- `player`: whom it serves of its own accord, or nil. Somebody who is only under a Command is the world's, and is seen.
function actors.noteServes(obj, player)
    local o, key = actors.offStage, refKeyOf(obj)
    o.of[key] = player and { id = math.floor(player), obj = obj } or nil
    if o.last[key] and not (player and o.ids and o.ids[math.floor(player)]) then actors.seenAgain(key) end
end

-- ActorMoveBatch arrives decoded (like MP_MoveBatch) as an array of {ref,x,y,z,yaw,pitch,
-- flags,animVel}; route each to its ref-keyed puppet.
-- OT3-2704: one function for every entry of every batch, not two made anew for each (OT3-2537 did it for players).
do
    local function sameBody(row, obj) return row.obj:isValid() and row.obj.id == obj.id end
    function actors.takePose(e, now)
        if type(e) ~= 'table' then return end
        local obj = nil
        if ghosts.isGhostNet(e.net) then ghosts.pose(e, now) else obj = actorOf(e) end -- OT3-274: a ghost-addressed entry
        -- OT3-1165: a body this world holds DISABLED is not puppeted: the puppet's first pose
        -- snaps it into place with a Lua teleport, and a teleport enables a disabled ref
        -- (objectbindings.cpp). A pose is never what decides what a character sees (the cell
        -- state, ObjectEnabled and the phase view do), so one that reached us by mistake must
        -- not show another character's quest actor (B saw A's duma gro-lag2 that way).
        if obj and actors.isDisabled(obj) then return end
        if obj and not types.Player.objectIsInstance(obj) then
            local key = refKeyOf(obj)
            local row = puppetActors[key]
            if row then
                local okV, same = pcall(sameBody, row, obj)
                if not (okV and same) then puppetActors[key] = nil end
            end
            if not puppetActors[key] then
                -- We got a pose for an actor we aren't puppeting yet (entered the cell after
                -- the holder): attach now.
                local ok = pcall(function()
                    obj:addScript('scripts/mp/puppet.lua', { actorKey = key })
                end)
                if ok then
                    puppetActors[key] = { obj = obj, cellKey = actors.cellKeyFor(key, obj) }
                    actors.dropRelayedFx(key, obj) -- OT3-1453: the holder re-sends what still holds
                    -- OT3-1163: a death it missed while not puppeted (MP_ActorDeath, a cell record)
                    -- is applied now, as the cell sweep's attach does (attachActorPuppets).
                    if pendingDeaths[key] then
                        pendingDeaths[key] = nil
                        killRecorded1(obj, key)
                    else
                        -- Finding 882: a body the engine cleared is in no list the attach sweep reads.
                        standIfForgotten(puppetActors[key].cellKey, key, obj)
                    end
                end
            end
            e.t = now
            e.actorKey = key -- re-arms a puppet detached a moment ago (puppet.lua MP_Pose)
            -- OT3-903: the holder's z beside the drawn one, for the probe (row.hz): a copy drawn
            -- under its floor says whether the holder's body is there too.
            if puppetActors[key] and type(e.z) == 'number' then puppetActors[key].hz = e.z end
            local known = row ~= nil and puppetActors[key] == row
            if known and actors.restsUnseen(key, e) then return end -- OT3-3714 (its first pose is let through: the body gets its place)
            actors.offStage.last[key] = nil
            pcall(actors.sendPose, obj, e, known)
        end
    end
end
actors.handlers.MP_ActorMoveBatch = function(batch)
    local now = core.getRealTime()
    batchesIn = batchesIn + 1
    -- OT3-278: each entry isolated (an unloaded handle threw in objectIsInstance and lost every
    -- later actor's pose), and a puppet row whose body went stale is dropped and re-attached.
    for _, e in ipairs(batch) do guard.entry('ActorMoveBatch', actors.takePose, e, now) end
end

-- The holder says an actor has LEFT the cell it was being simulated in. Without this the
-- puppet stands where the pose stream stopped -- which is what left a travelling companion
-- behind for everyone except the player who recruited them.
-- Finding 2057: A CREATURE CAME OUT OF A ROOM THIS PAGE HAS NEVER LOADED: the rat a friend commands, whoever chased them out of
-- a cave. A content ref names nothing until the cell the content files place it in is loaded, so the move was dropped here, every
-- pose after it too, and it stood beside the friend unseen until we left the room and came back (then the state's `visitors` brings it).
-- `home`: that cell, where it is not the one it left (worldstate.ts homeIfElsewhere). Loaded once: the ref resolves from then on.
function actors.outOfUnseenRoom(data)
    if data.ref == nil or data.net ~= nil or data.vphase ~= nil then return nil end
    local home, t0 = type(data.home) == 'string' and data.home or data.cellKey, core.getRealTime()
    local n = variants.loadCellStore(home)
    local ms, obj = (core.getRealTime() - t0) * 1000, actorOf(data)
    if obj then
        print(string.format('[mp] actor %s came out of %s, which was not loaded here: loaded in %.1f ms (%s things)', tostring(obj.recordId), tostring(home), ms, tostring(n)))
    end
    return obj
end

actors.handlers.MP_ActorCellChange = function(data)
    if type(data.toCellKey) ~= 'string' then return end
    local obj = actorOf(data) or actors.outOfUnseenRoom(data)
    if not obj then return end
    local key = refKeyOf(obj)
    -- DETACH FIRST. The puppet script suppresses this actor's own AI, and it is keyed to the
    -- cell it was puppeted in; carrying it across would leave an actor frozen in a cell whose
    -- holder has never heard of it. The destination cell's holder re-attaches on its next
    -- pose, which is the same path an actor entering a cell already takes.
    local p = puppetActors[key]
    if p then
        actors.dropRelayedFx(key, p.obj) -- OT3-1453
        pcall(function() p.obj:sendEvent('MP_Detach', {}) end)
        puppetActors[key] = nil
    end
    handedOff[key] = nil -- handed back to us (OT3-204): ours to simulate again
    -- AN EXTERIOR KEY IS NOT A CELL NAME. teleport() takes a cell NAME (interiors) or '' for
    -- the exterior, where the position picks the grid square; "x,y" is our own key and the
    -- engine looked it up as a name, failed inside the pcall, and the actor never arrived --
    -- so every NPC that walked outdoors kept standing indoors on every other screen.
    local cellArg = data.toCellKey:match('^%-?%d+,%-?%d+$') and '' or data.toCellKey
    movedTo[key] = { cellKey = data.toCellKey, frame = frameNo }
    leftHome[key] = obj -- OT3-1063 (finding 048)
    -- OT3-1063 (finding 049): a phase's own move (an escort's walk: worldstate.ts variant relay) is
    -- a fact of that phase, never a shared away row, so no cell state's silence may send it home.
    actors.phaseMoved[key] = data.phased == true or nil
    actors.noteNpcMove(obj, 'cellchange', data) -- OT3-903 (another cell: not judged)
    -- OT3-1165: a move never enables a body this world holds off. Finding 1460: but a private copy's move is told to its
    -- own world only (relayVariant), and a body hidden at home as "not here" (we met the copy later, or came home first) is it.
    if actors.isDisabled(obj) then
        if data.phased ~= true or not (deps and deps.showBodyFn) then return end
        deps.showBodyFn(obj)
    end
    retry.teleport(obj, cellArg, util.vector3(data.x or 0, data.y or 0, data.z or 0))
end

-- OT3-204: AN ACTOR WE STREAMED HAS CROSSED INTO A CELL ANOTHER PEER HOLDS (a region border).
-- The server sends this to the old holder only, after relaying our ActorCellChange to the new
-- one. Our copy is still loaded here (the border ring is loaded on both sides) and would keep
-- running its own AI -- and walk back into a cell we hold and be streamed by us AND by the new
-- holder. So it becomes a puppet at once, AI off, driven by the new holder's poses.
actors.handlers.MP_ActorHandoff = function(data)
    local obj = actorOf(data)
    if not obj or type(data.cellKey) ~= 'string' then return end
    local key = refKeyOf(obj)
    handedOff[key] = true
    if puppetActors[key] then
        puppetActors[key].cellKey = data.cellKey
        return
    end
    local ok = pcall(function() obj:addScript('scripts/mp/puppet.lua', { actorKey = key }) end)
    if ok then puppetActors[key] = { obj = obj, cellKey = data.cellKey }; actors.dropRelayedFx(key, obj) end -- OT3-1453
end

actors.handlers.MP_ActorStatsDynamic = function(data)
    local obj = actorOf(data)
    if obj and puppetActors[refKeyOf(obj)] then
        -- OT3-781: alive on the holder, dead here: a revive this engine never got. The bar alone
        -- does not clear the engine's dead state (puppet.lua MP_Stats); only a resurrect does.
        local key = refKeyOf(obj)
        if type(data.hp) == 'table' and type(data.hp.c) == 'number' and data.hp.c > 0 and not recordedDead[key]
            and core.getRealTime() - (killedAt[key] or -1e9) > STATS_REVIVE_GUARD_S then
            local okd, dead = pcall(types.Actor.isDead, obj)
            if okd and dead and not actors.riseWaits(key) then
                print(string.format('[mp] actor %s alive on its holder (hp %.1f), dead here: stood up', tostring(obj.recordId), data.hp.c))
                actors.reviveLocal(obj, actors.raisedByScript(puppetActors[key].cellKey, key))
            end
        end
        pcall(function() obj:sendEvent('MP_Stats', { hp = data.hp, mp = data.mp, ft = data.ft, hit = data.hit, was = data.was, kd = data.kd, pn = data.pn, arm = data.arm, again = data.again }) end)
        if type(data.blk) == 'string' then pcall(function() obj:sendEvent('MP_Blocked', { snd = data.blk }) end) end -- finding 1978
    end
end

-- The holder says what magic SHOWS on this actor (#296). Applied in place: activeSpells:add is
-- a global-context call for a foreign actor, and the puppet's own engine expires a timed
-- effect on the same clock; a remove after that is a no-op. Same shape as the avatar path
-- (global.lua MP_AvatarActiveSpells): stackable per instance, resistances already rolled.
actors.handlers.MP_ActorEffects = function(data)
    local obj = actorOf(data)
    if not obj or not puppetActors[refKeyOf(obj)] then return end
    local key = refKeyOf(obj)
    local spells = types.Actor.activeSpells(obj)
    local Fx = actors.effectfx
    local relayed = actors.fxRelayed[key] or {}
    actors.fxRelayed[key] = relayed
    -- OT3-1453: what is on the copy now (relayed adds carry caster = the actor itself).
    local onCopy = {}
    pcall(function()
        for _, active in pairs(spells) do
            if active.temporary and active.id then onCopy[active.id] = true end
        end
    end)
    local named, byId, removed = {}, {}, {}
    for _, sp in ipairs(data.add or {}) do
        local localId = sp.id and deps.toLocal(sp.id)
        -- Finding 1374: one that is only a glow (`effects` empty) was left out: nobody saw a body burn.
        if localId and type(sp.effects) == 'table' and (#sp.effects > 0 or (type(sp.glow) == 'table' and #sp.glow > 0))
            and Fx.concernsUs(obj.recordId, sp.by, deps.ownIdFn and deps.ownIdFn() or nil, ghosts.inParty) then -- finding 2147
            named[#named + 1] = localId
            byId[localId] = byId[localId] or sp
        end
    end
    for _, sp in ipairs(data.remove or {}) do
        local localId = sp.id and deps.toLocal(sp.id)
        if localId then removed[#removed + 1] = localId end
    end
    local toAdd, toDrop = Fx.plan(relayed, onCopy, named, data.full == true, removed)
    for _, localId in ipairs(toDrop) do
        actors.removeRelayedSpell(obj, spells, localId)
        relayed[localId] = nil
    end
    for _, localId in ipairs(toAdd) do
        local sp = byId[localId]
        local elapsed = type(sp.elapsed) == 'number' and sp.elapsed > 0 and sp.elapsed or nil
        -- Finding 1374: the glowing ones go on as well, at a size of 0: no harm is done here (the holder's
        -- bars say it), and a script that asks this copy GetEffect gets the holder's answer.
        local put, none = {}, nil
        for _, i in ipairs(sp.effects) do put[#put + 1] = i end
        for _, i in ipairs(type(sp.glow) == 'table' and sp.glow or {}) do
            put[#put + 1] = i
            none = none or {}
            none[i] = 0
        end
        local ok = pcall(function()
            spells:add({ id = localId, effects = put, magnitudes = none, caster = obj, stackable = true, elapsed = elapsed,
                ignoreResistances = true, ignoreSpellAbsorption = true, ignoreReflect = true, quiet = true })
        end)
        if ok then relayed[localId] = true end
        -- OT3-1063 (finding 012): what it SHOWS on the copy. The burst only for a spell the actor
        -- cast on itself: a player's spell on it already burst where it struck (the caster's seam,
        -- an observer's cosmetic bolt). The glow of a shield or a burning body, never applied here.
        local rec = Fx.recordOf(core, types, localId)
        local glow = rec and type(sp.glow) == 'table' and Fx.idsAt(rec, sp.glow) or {}
        local burst = rec and sp.self == true and type(sp.effects) == 'table' and Fx.idsAt(rec, sp.effects) or {}
        if #glow > 0 or #burst > 0 then
            pcall(function()
                local before = Fx.castBefore(elapsed) -- OT3-2714
                obj:sendEvent('MP_EffectFx', { burst = #burst > 0 and burst or nil, before = before or nil,
                    glow = #glow > 0 and { key = localId, ids = glow, ttl = Fx.ttlOf(rec, sp.glow), sound = sp.self == true and not before } or nil })
            end)
        end
    end
end

-- One relayed spell off a copy, and its glow (OT3-1453; the #296 remove path).
function actors.removeRelayedSpell(obj, spells, localId)
    pcall(function() obj:sendEvent('MP_EffectFx', { unglow = localId }) end)
    pcall(function()
        local list = spells or types.Actor.activeSpells(obj)
        local ids = {} -- every instance (the adds are stackable), collected before removing any
        for _, active in pairs(list) do
            if active.temporary and active.id == localId and active.activeSpellId then ids[#ids + 1] = active.activeSpellId end
        end
        for _, aid in ipairs(ids) do list:remove(aid) end
    end)
end

-- OT3-1453: every spell this client relayed onto the copy `key` comes off, when the puppet
-- detaches (nobody will send its remove any more) and when it attaches again (a remove sent while
-- we were away, or the cell was unloaded, never came; the holder re-sends what still holds).
-- A body that is not valid keeps the record, so the next attach drops it.
function actors.dropRelayedFx(key, obj)
    local relayed = key and actors.fxRelayed[key]
    if not relayed or next(relayed) == nil then return end
    local okV, valid = pcall(function() return obj ~= nil and obj:isValid() end)
    if not (okV and valid) then return end
    local okS, spells = pcall(types.Actor.activeSpells, obj)
    if not okS then return end
    for localId in pairs(relayed) do actors.removeRelayedSpell(obj, spells, localId) end
    actors.fxRelayed[key] = nil
end

-- PERSONAL DISPOSITION (OT3-155, OT3-278): how an NPC feels about a character = the SHARED
-- base (the holder's value: record, world scripts) + that character's own MODIFIER (their
-- persuasion, bribes, the ModDisposition of their own dialogue results). The engine keeps one
-- number per NPC, so this client writes base + its own modifier into it and remembers both.
-- Racial/faction/clothing/crime terms are not in either: the engine derives them on each
-- client against that client's own player.
local dispBase = {}    -- refKey -> the shared base the holder last said
local dispMod = {}     -- refKey -> this character's modifier
actors.dispUnheard = {} -- finding 1503: refKey -> true: ours so far is only what lines of this session added
local dispApplied = {} -- refKey -> the modifier currently written into the engine value
local personalFor = {} -- holder only: refKey -> { [playerId] = modifier } (for its AI)
-- OT3-883: refKey -> the engine value as this client last left it on purpose (applyPersonal's
-- write, a conversation's end). Kept across reset like dispApplied: the engine still holds it.
local dispWritten = {}
actors.dispSaidAt = {} -- finding 1703: refKey -> when a talk's end was last sent
actors.DISP_SAID_S = 3 -- a round trip with room
actors.dispSoFar = {} -- finding 2668: refKey -> { start = our mod as the talk began, n = what of the open talk the server has heard }
actors.dispUnsaid = {} -- finding 1703: refKey -> what the open talk has changed and a base told since has taken into our modifier
local function clampDisp(v) return math.max(0, math.min(100, math.floor(v + 0.5))) end
-- Finding 909: the ENGINE's value is not 0 to 100. It leaves out race, Personality, faction, disease
-- and crime; whoever these count against (the Nerevarine with a Temple priest: -24) is liked by 100
-- at a base of 124. Written back as 100 the priest thought less of them after every new visit.
local function engineDisp(v) return math.floor(v + 0.5) end

function actors.appliedModOf(obj)
    return dispApplied[refKeyOf(obj)] or 0
end

-- The shared base, without our modifier: what the holder said, else the engine value less
-- what we added to it.
function actors.sharedDispositionOf(obj)
    local key = refKeyOf(obj)
    if dispBase[key] ~= nil then return dispBase[key] end
    local ownPlayer = world.players[1]
    if not (ownPlayer and ownPlayer:isValid()) then return nil end
    local ok, d = pcall(function() return types.NPC.getBaseDisposition(obj, ownPlayer) end)
    if not (ok and type(d) == 'number') then return nil end
    return d - (dispApplied[key] or 0)
end

function actors.personalModOf(obj)
    return dispMod[refKeyOf(obj)]
end

local function applyPersonal(obj)
    local key = refKeyOf(obj)
    local base = actors.sharedDispositionOf(obj)
    local ownPlayer = world.players[1]
    if base == nil or not (ownPlayer and ownPlayer:isValid()) then return end
    dispBase[key] = base
    local mod = dispMod[key] or 0
    local v = engineDisp(base + mod)
    local ok = pcall(function() types.NPC.setBaseDisposition(obj, ownPlayer, v) end)
    if ok then dispApplied[key], dispWritten[key] = mod, v end
end

-- OT3-883: WHAT THIS CLIENT CHANGED THAT NOTHING RECORDED YET. The engine keeps one value per
-- NPC; on a client only this character moves it (a world script runs on the peer, a client-class
-- script's change is noted), so a value that differs from the one we last wrote is ours: a line's
-- ModDisposition in a conversation still open (quests.lua reads the change at its end), a
-- dialogue result run outside one. The holder's next shared base wrote over it (applyPersonal is
-- base + our modifier): the line the result was meant to unlock never answered (FG_DebtOrc's
-- "juicedaw feather ring", A2_3_CorprusSafe, B6_UlesHort in the 8f7a1778 quest matrix), and a
-- conversation that ended at its start value sent nothing. Nothing written yet: the record's own.
-- A sim peer's own world scripts move its values: never its drift.
local function unrecordedDrift(obj, key)
    if mp.isSystem() then return 0 end
    local ownPlayer = world.players[1]
    if not (ownPlayer and ownPlayer:isValid()) then return 0 end
    local okN, now = pcall(function() return types.NPC.getBaseDisposition(obj, ownPlayer) end)
    if not (okN and type(now) == 'number') then return 0 end
    local ref = dispWritten[key]
    if ref == nil then
        local okR, r = pcall(function() return types.NPC.record(obj).baseDisposition end)
        ref = (okR and type(r) == 'number') and r or nil
    end
    if ref == nil then return 0 end
    return now - ref
end
actors._unrecordedDrift = unrecordedDrift -- test handle

-- Holder side: a character's modifier with this NPC, from the server.
function actors.notePersonalFor(obj, playerId, mod)
    local key = refKeyOf(obj)
    local t = personalFor[key]
    if not t then t = {}; personalFor[key] = t end
    t[playerId] = math.max(-100, math.min(100, math.floor(mod + 0.5)))
    -- Finding 564: THE ENGINE WEIGHS IT TOO. It decides whom an NPC attacks (getFightTerm), and it
    -- knew the shared base only: an NPC this character had won over attacked them all the same.
    local mine = actors.personalOf[playerId]
    if not mine then mine = {}; actors.personalOf[playerId] = mine end
    mine[key] = { obj = obj, mod = t[playerId] }
    if actors.personalBody[playerId] ~= nil then actors.sendPersonal(playerId, actors.playerObjOf(playerId), mine[key]) end
end
actors.personalOf = {} -- holder: playerId -> refKey -> { obj, mod }
actors.personalBody = {} -- holder: playerId -> the id of the body the engine was told about
function actors.sendPersonal(playerId, body, e)
    if not (mp.isSystem() and mp.setPersonalDisposition and body and body.id == actors.personalBody[playerId]) then return end
    pcall(mp.setPersonalDisposition, e.obj, body, e.mod)
end
-- avatars.lua, once this body has its character key: the engine files it under the character.
function actors.pushPersonals(playerId, body)
    if actors.personalBody[playerId] == body.id then return end
    actors.personalBody[playerId] = body.id
    for _, e in pairs(actors.personalOf[playerId] or {}) do actors.sendPersonal(playerId, body, e) end
end
-- The player left: their session number goes to somebody else one day.
function actors.forgetPersonals(playerId)
    actors.personalOf[playerId], actors.personalBody[playerId] = nil, nil
    for _, t in pairs(personalFor) do t[playerId] = nil end
end

-- How this NPC feels about one avatar on the holder: the shared base + that character's
-- modifier when the server told us one (the engine adds the same: mp.setPersonalDisposition).
function actors.dispositionToward(obj, playerId)
    local base = actors.sharedDispositionOf(obj)
    if base == nil then return nil end
    local t = personalFor[refKeyOf(obj)]
    return clampDisp(base + ((t and t[playerId]) or 0))
end

-- The holder says what this actor is wearing. Handed to the puppet script, which already knows
-- how to turn record ids into equipped objects and retry until the items exist (puppet.lua
-- MP_Equip / pendingEquip) -- the same path a remote PLAYER's equipment takes.
-- The holder says how this NPC now feels. Applied directly rather than through the puppet:
-- disposition lives on the actor's own stats, and setBaseDisposition is a GLOBAL-context call
-- (local scripts may only modify themselves), which is the context this handler runs in.
actors.handlers.MP_ActorDisposition = function(data)
    local obj = actorOf(data)
    if not obj then return end
    -- OT3-278: the server tells the HOLDER each character's modifier, for its AI's decisions
    -- about that avatar. Kept here only; never written into the shared value.
    if data.personalFor ~= nil then
        if type(data.personal) == 'number' then actors.notePersonalFor(obj, data.personalFor, data.personal) end
        -- Finding 983: he runs from that player only ("Get away from me, vampire!" is ModFlee 100).
        local body = type(data.flee) == 'number' and mp.isSystem() and actors.playerObjOf(data.personalFor)
        if body and mp.setAvatarDread then pcall(mp.setAvatarDread, obj, body, math.floor(data.flee)) end
        return
    end
    actors.applyCombatMemory(obj, data.cm, deps.ownIdFn and deps.ownIdFn()) -- OT3-505: only a holder's beat carries it
    actors.applyAiPackage(obj, data.ap, deps.ownIdFn and deps.ownIdFn()) -- OT3-356: likewise
    -- Finding 1304: a fight's end is said once, to those who stand there. Whoever had left (a thief, out of
    -- the door) kept a Combat package on their copy, which runs no AI and so never ended it: back in the
    -- shop the owner was "in combat" with them, sold nothing and kept them from resting. The holder says
    -- what the actor does to everybody who comes in; an ordinary package and no foe is no fight.
    -- Finding 1509: not while we talk to it. A line that begins a fight and changes its Fight as well brought this very word
    -- back, and the fight was off our copy before companion.lua had claimed it for us (noteCombat).
    if actors.apIsCalm(data.ap) and not mp.isSystem() and not held[data.cellKey or ''] and not actors.inTalkWith(obj) then
        pcall(function() obj:sendEvent('MP_ScriptOrderSelf', { kind = 'fightover' }) end)
    end
    local ownPlayer = world.players[1]
    if not (ownPlayer and ownPlayer:isValid()) then return end
    -- OT3-155/OT3-278: three kinds of body. `personal` is OUR character's modifier (the server
    -- replays it on entering the cell); `own` is an older record of our absolute value (turned
    -- into a modifier against the shared base); a bare `disposition` is the holder's SHARED
    -- base. Absent all three when another player's conversation changed only Fight/Flee/Alarm.
    -- The engine always ends up holding base + our modifier.
    local key = refKeyOf(obj)
    if type(data.personal) == 'number' then
        -- Finding 1703: he has walked into another cell since we last talked, and the server tells us our standing
        -- with him again in the middle of a talk (quests.ts tellHolderOfNpc): the bribe just paid was written over
        -- and never sent. What the talk has changed so far goes on top. And its word from before it had heard the
        -- end of the talk is older than ours.
        local said = actors.dispSaidAt[key]
        -- Finding 2660: `heard`: said because of a blow of ours, which went out after the end of the talk did.
        if data.heard == true or not (said and core.getRealTime() - said < actors.DISP_SAID_S) then
            local ours = 0
            if actors.inTalkWith(obj) then
                ours = (actors.dispUnsaid[key] or 0) + unrecordedDrift(obj, key)
                actors.dispUnsaid[key] = ours
                ours = ours - (actors.dispSoFar[key] and actors.dispSoFar[key].n or 0) -- finding 2668: that much is in its figure
            end
            dispMod[key], actors.dispUnheard[key] = math.max(-100, math.min(100, data.personal + ours)), nil
            applyPersonal(obj)
        end
    elseif type(data.own) == 'number' then
        local base = actors.sharedDispositionOf(obj)
        if base then
            dispMod[key] = data.own - base
            applyPersonal(obj)
        end
    elseif type(data.disposition) == 'number' then
        -- OT3-883: what we changed since our last write stays ours, under the new base.
        local drift = unrecordedDrift(obj, key)
        if drift ~= 0 then
            dispMod[key] = math.max(-100, math.min(100, (dispMod[key] or 0) + drift))
            actors.dispUnsaid[key] = actors.inTalkWith(obj) and (actors.dispUnsaid[key] or 0) + drift or nil -- finding 1703
        end
        dispBase[key] = data.disposition
        applyPersonal(obj)
    end
    -- Finding 732: the merchant's Mercantile as a line of ours left it, told on entering. Self-gated too.
    if type(data.mc) == 'number' and not mp.isSystem() then pcall(function() obj:sendEvent('mpSetStats', { mc = clampDisp(data.mc) }) end) end
    -- FIGHT/FLEE/ALARM ON THE ACTOR. Stat setters are Self-gated (mwlua/stats.cpp), unlike
    -- setBaseDisposition: written from here they threw inside the pcall and no AI setting
    -- ever reached another client. companion.lua (on every NPC and creature) writes them.
    if type(data.ai) == 'table' then
        local ai = {}
        for _, k in ipairs(AI_SETTINGS) do
            local v = tonumber(data.ai[k])
            if v then ai[k] = math.floor(v) end
        end
        if next(ai) and actors.takesAi(obj, ai) then pcall(function() obj:sendEvent('mpSetStats', { ai = ai }) end) end -- finding 1703
    end
end

-- COMPANIONS, the sending half. Called from global.lua when an actor's OWN script reports a
-- change in who it follows -- which is how the fact gets here at all, because a global script
-- cannot read AI package state for a foreign actor. ActorAI has been relayed by the server
-- since M4 and no client ever sent one; this is that gap closed.
--
-- Holder-only, like every other actor fact: two clients both announcing the same follower
-- would fight over it, and the holder is the one whose simulation is authoritative anyway.
local claimedFollow = {} -- refKey -> true: actors we told the server follow US while not holding
actors.followsDummy = {} -- refKey -> true: on the peer, who last said they follow its own dummy player

function actors.noteFollow(obj, target, escort)
    if not (obj and obj:isValid()) then return end
    local cellKey = actors.cellKeyOfObj(obj)
    if not cellKey then return end
    -- nil target is a real value here: it means 'stopped following', which has to travel or a
    -- dismissed companion keeps trailing everyone else forever.
    local followId = deps.playerIdOf and deps.playerIdOf(target) or nil
    -- Finding 271: on the peer a record's built-in "AIFollow player" (Rerlas Mon's pets, placed
    -- for a buyer) resolves to the peer's parked dummy player, which names nobody. Sent, it read
    -- as "follows nobody" and stripped the Follow off the buyer's puppet before the buyer's client
    -- could file its claim. The owner's claim (worldstate.ts followClaim) is what starts it here.
    -- And its end is as silent. The claim starts Follow on the buyer's avatar, an NPC to the pet's own script, which then
    -- reports "nobody": sent, it took the follow off the buyer's puppet, and that page ended its own claim (s2033).
    if mp.isSystem() then
        local key = refKeyOf(obj)
        local ofDummy = actors.followsDummy[key]
        actors.followsDummy[key] = (target ~= nil and followId == nil) or nil
        if followId == nil and (target ~= nil or ofDummy) then return end
    end
    local epoch = actors.epochOf(cellKey)
    if not actors.isHolderOf(cellKey) then
        -- RECRUITING IS A DIALOGUE ACTION, and dialogue runs on the recruiting player's own
        -- client -- which, on a peer-simulated world, is never the holder. Holder-only here
        -- meant the fact was born on a non-holder and thrown away, so no companion ever
        -- followed anyone on any screen. A non-holder may still say exactly one thing about an
        -- actor: "this one now follows ME" (or stopped). The server holds it to that
        -- (worldstate.ts followClaim) and relays it to the holder, who starts the package.
        local key = refKeyOf(obj)
        local own = deps.ownIdFn and deps.ownIdFn() or nil
        if followId ~= nil and followId ~= own then
            pcall(function() mp.set('followClaim', 'not-mine:' .. tostring(followId) .. '/' .. tostring(own)) end)
            return
        end
        if followId == nil and not claimedFollow[key] then return end
        -- Finding 708: a walk the server told this page of (actors.noteWalk) is not claimed back. Whatever is said of it next is the player's.
        local told = actors.walkJustPut[key]
        actors.walkJustPut[key] = nil
        if followId ~= nil and told and core.getRealTime() <= told then return end
        actors.toldWalks[key] = nil
        claimedFollow[key] = (followId ~= nil) or nil
        epoch = epoch or 0 -- a claim is not epoch-checked; the field only has to be present
    end
    local body = withAddr({
        cellKey = cellKey, epoch = epoch, follow = followId,
        escort = (followId ~= nil and type(escort) == 'table') and escort or nil,
    }, obj)
    -- Scenario mirror (s114): what went out, or why nothing did.
    pcall(function() mp.set('followClaim', body and ('sent:' .. tostring(followId)) or 'no-addr') end)
    if not body then return end
    if actors.isHolderOf(cellKey) then mp.sendEvent('ActorAI', body); return end
    -- Finding 1442: said once, like the stage of the same line. In a socket that had died it was lost, and the
    -- NPC stood there for good. `mine`: whoever says it, our id is another one after a reconnect.
    body.mine = true
    outbox.send('ActorAI', body)
end

-- OT3-278 (F5): the server refused our follow claim (another character has this NPC and no
-- private copy could be made). Drop the package our dialogue stacked on the puppet, which
-- the holder never runs, and forget the claim so no "stopped following" goes out for it.
function actors.dropFollowClaim(data)
    local obj = actorOf(data)
    if not obj then return false end
    local key = refKeyOf(obj)
    claimedFollow[key], actors.toldWalks[key], actors.walkJustPut[key] = nil, nil, nil
    pcall(function() obj:sendEvent('RemoveAIPackages', 'Follow') end)
    pcall(function() obj:sendEvent('RemoveAIPackages', 'Escort') end)
    return true
end

-- PERSUASION, the sending half. Called by quests.lua when a conversation ends and the NPC's
-- disposition is not what it was when it began. The server admits it from the player who
-- held that NPC's dialogue lock (worldstate.ts), so this is sent BEFORE the lock is released.
-- Finding 2668: the same in the middle of the talk (quests.lua tellTalkSoFar). Only the server hears it: here the talk goes on, and its end
-- records. Not through the outbox: after a dropped line the server admits one word of that talk, and that is its end's. A line that drops
-- under the open window closes the talk without an end; what was told before it is kept.
function actors.noteTalkSoFar(obj, disposition, before)
    if not (obj and obj:isValid()) or mp.isSystem() then return end
    local cellKey, key = actors.cellKeyOfObj(obj), refKeyOf(obj)
    if not cellKey then return end
    local was = actors.dispSoFar[key]
    local base = dispBase[key] or (before - (dispApplied[key] or 0))
    local mod = math.max(-100, math.min(100, math.floor(disposition - base + 0.5)))
    -- What the record held as the talk began. Not `before` less today's base: the holder may have told a new one in the middle of the talk.
    local start = was and was.start
    if not start and (dispMod[key] or dispBase[key]) then start = (dispMod[key] or 0) - (actors.dispUnsaid[key] or 0) end
    start = start or math.floor(before - base + 0.5)
    local body = withAddr({ cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0, disposition = clampDisp(disposition), mod = mod }, obj)
    if not body then return end
    mp.sendEvent('ActorDisposition', body)
    actors.dispSoFar[key] = { start = start, n = mod - start }
    actors.dispSaidAt[key] = core.getRealTime()
end

function actors.noteDisposition(obj, disposition, ai, before, mercantile)
    if not (obj and obj:isValid()) or type(disposition) ~= 'number' then return end
    local cellKey = actors.cellKeyOfObj(obj)
    if not cellKey then return end
    -- OT3-278: what the conversation changed is OUR modifier: the value now, less the shared
    -- base. Kept here at once, so the holder's next broadcast lands under it, not over it.
    -- The base is what the holder said; failing that, the value the conversation began with
    -- (`before`, quests.lua lockDisposition) less what we had added to it then.
    local key = refKeyOf(obj)
    local base = dispBase[key]
    if base == nil and type(before) == 'number' then base = before - (dispApplied[key] or 0) end
    if base == nil then base = actors.sharedDispositionOf(obj) end
    local mod = nil
    if base then
        mod = math.max(-100, math.min(100, math.floor(disposition - base + 0.5)))
        dispBase[key], dispMod[key], dispApplied[key], actors.dispUnheard[key] = base, mod, mod, nil
    end
    dispWritten[key], actors.dispUnsaid[key], actors.dispSoFar[key] = engineDisp(disposition), nil, nil -- OT3-883: recorded now (the engine holds it)
    local body = withAddr({
        cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0,
        disposition = clampDisp(disposition), -- absolute: what an older server stores
        mod = mod, -- OT3-278: this character's modifier over the shared base
        ai = ai, -- #229: Fight/Flee/Alarm the conversation changed (nil = unchanged)
        mc = mercantile and clampDisp(mercantile), -- finding 732: the merchant's skill (nil = unchanged)
    }, obj)
    -- OT3-278: through the outbox. Replayed after a reconnect, the server admits it once for the
    -- conversation the dropped session was in (quests.ts noteDroppedTalks).
    if body then outbox.send('ActorDisposition', body); actors.dispSaidAt[key] = core.getRealTime() end
end

-- OT3-451: A SCRIPT CHANGED HOW THIS NPC FEELS, OUTSIDE ANY CONVERSATION (ScriptNote
-- 'disposition': a client-class script's SetDisposition / ModDisposition on a puppet --
-- vivecArenaScript, the Follow scripts, the vampire clans, the Prison/Corprus "safe" scripts).
-- The engine already holds the new value, but the holder's next shared base would land over it
-- (applyPersonal writes base + OUR modifier), so the change becomes our modifier: kept here at
-- once and stored on the character by the server (ScriptDisposition), which replays it on
-- entering the cell like a persuasion. From the note's own numbers (`before`, set|mod `value`),
-- not the engine's value now: a holder broadcast may have rewritten it since.
function actors.noteScriptDisposition(n)
    if mp.isSystem() or type(n) ~= 'table' then return end
    local obj = n.ref
    local ok, valid = pcall(function() return obj and obj:isValid() end)
    if not (ok and valid) then return end
    local value, before = tonumber(n.value), tonumber(n.before)
    if value == nil or before == nil or (n.recordId ~= 'set' and n.recordId ~= 'mod') then return end
    local key = refKeyOf(obj)
    local base = dispBase[key]
    if base == nil then base = before - (dispApplied[key] or 0) end
    local now = (n.recordId == 'set') and value or (before + value)
    local mod = math.max(-100, math.min(100, math.floor(now - base + 0.5)))
    -- Finding 730: somebody this session has not met (Arrille in his shop, swayed by Fargoth's line). The server
    -- may hold what they thought of us before, and tells us on entering only: it adds the change itself.
    -- Finding 1503: and it goes on doing so until it has told us. What we knew after the first such line was that line alone,
    -- and the second one (Caius sways the same six trainers at every report) went out whole, over a bribe of last week.
    if dispMod[key] == nil or n.recordId ~= 'mod' then actors.dispUnheard[key] = n.recordId == 'mod' or nil end
    local add = actors.dispUnheard[key] and value or nil
    dispBase[key], dispMod[key] = base, mod
    applyPersonal(obj)
    local cellKey = n.cellKey or actors.cellKeyOfObj(obj)
    local body = cellKey and withAddr({ cellKey = cellKey, mod = mod, add = add, script = n.script }, obj)
    if body then outbox.send('ScriptDisposition', body) end
end

-- COMBAT STATE, the sending half. Holder-only (the holder is where the fight is real): who
-- this actor is fighting, when that is a player. Rides ActorAI with a `combat` field so the
-- client's AI-off puppet can be put into the same state and vanilla's own checks -- rest
-- refused while an enemy is on you, no greeting from someone swinging at you -- read true.
-- refKey -> true while the actor's own script last reported a Combat package with a live
-- target (any target, not only a player). Global context cannot read an actor's AI stack,
-- so this is the only "is it fighting" the follow-teleport (global.lua) can ask.
local inCombat = {}
-- refKey -> the PLAYER id it fights (nil: nobody, or a non-player foe). For the mind-spell gate
-- (combat.lua mindRefusal): a player's Calm or Frenzy must not take another player's fight.
local combatFoe = {}
function actors.combatFoeOf(obj)
    return combatFoe[refKeyOf(obj)]
end

-- The dialogue lock lives in quests.lua; required lazily (both load inside global.lua).
local function talkingTo(obj)
    local ok, quests = pcall(require, 'scripts.mp.quests')
    return ok and type(quests) == 'table' and quests.isTalkingTo ~= nil and quests.isTalkingTo(obj) == true
end
actors.inTalkWith = talkingTo
function actors.takesAi(obj, ai)
    if mp.isSystem() then return true end
    local ok, quests = pcall(require, 'scripts.mp.quests')
    return not (ok and type(quests) == 'table' and quests.takesAiOf and quests.takesAiOf(obj, ai) == false)
end

function actors.inCombat(obj)
    return inCombat[refKeyOf(obj)] == true
end

-- Finding 1433: WE DIED, SO NOBODY FIGHTS US ANY MORE. The holder looks once a second whom an actor fights and
-- says a change: a fight over sooner (Umbra, asked for a warrior's death, needs two blows) is never said, nor its
-- end, and the one our own StartCombat had put on the copy stayed for good. Called as we get up again; whoever
-- goes for us after that is said anew.
local fightsSaidOfUs = {} -- refKey -> true: the holder said it fights us, and has not said the end
function actors.fightsWithUsOver()
    if mp.isSystem() or not mp.endFightWithUs then return end
    for key, p in pairs(puppetActors) do
        local ok, had = pcall(mp.endFightWithUs, p.obj)
        if ok and had == true then -- s2171 reads it: one never said is one nobody would have ended
            print(string.format('[mp] up again after our death: %s still fought us on this page, ended (%s)',
                tostring(p.obj.recordId), fightsSaidOfUs[key] and 'said by the holder' or 'never said'))
        end
    end
    fightsSaidOfUs = {}
end

-- Finding 2653: the talk that ends here has set `obj` on us: claimed at once. The player strikes as soon as the window is closed, and
-- a blow that is there before the claim is an assault; one that comes after it finds the fight running (fork.ts 'already').
function actors.claimTalkFight(obj, player)
    actors.talkClaim = nil
    actors.noteCombat(obj, player)
    actors.talkClaim = { id = obj.id, at = core.getRealTime() }
end

-- OT3-1063 (finding 536): THE FIGHTS WE HOLD, FOR WHOEVER COMES LATER. The report below goes out
-- when the foe changes and never again, so a player who walked in, came through the door or logged
-- back in during the fight had no Combat package on their copy: no battle music, and an enemy
-- swinging at them that their engine called calm. catchUpCell marks the fights in the newcomer's
-- sight and fightsAgain says each once more, marked `again` (who has it already changes nothing).
-- After a moment: said before the newcomer's copy is a puppet, their own engine would run the fight.
local FIGHT_AGAIN_S = 1.5
local fightsHeld = {} -- refKey -> { obj, target, at = when to say it again }
-- Finding 1433: a player got up from their death, and their page took every fight with them off its copies
-- (fightsWithUsOver). Who still fights them here has no change to report. By then companion.lua has looked again.
function actors.fightsAgainFor(playerId)
    for _, f in pairs(fightsHeld) do
        local ok, theirs = pcall(function()
            if not deps.playerIdOf then return false end
            if deps.playerIdOf(f.target) == playerId then return true end
            for _, o in ipairs(f.others or {}) do if deps.playerIdOf(o) == playerId then return true end end
            return false
        end)
        if ok and theirs then f.at = core.getRealTime() + FIGHT_AGAIN_S end
    end
end
function actors.fightsAgain(now)
    for key, f in pairs(fightsHeld) do
        local ok, live = pcall(function() return f.obj:isValid() and f.target:isValid() end)
        if not (ok and live) then
            fightsHeld[key] = nil
        elseif f.at and now >= f.at then
            f.at = nil
            local cellKey = actors.noteCellOf(f.obj)
            if cellKey and actors.isHolderOf(cellKey) then actors.noteCombat(f.obj, f.target, true, f.others) end
        end
    end
end

-- `others` (finding 1435): the other players it fights. It strikes at one foe at a time, and somebody who went for our
-- companion first fought us as well without our page or the server knowing: a talk with it was granted, potions were
-- brewed and scrolls read in the middle of the fight.
function actors.noteCombat(obj, target, again, others)
    if not (obj and obj:isValid()) then return end
    if again ~= true then fightsHeld[refKeyOf(obj)] = target ~= nil and { obj = obj, target = target, others = others } or nil end
    inCombat[refKeyOf(obj)] = (target ~= nil) or nil
    local foeId = target ~= nil and deps.playerIdOf and deps.playerIdOf(target) or nil
    combatFoe[refKeyOf(obj)] = foeId
    if target ~= nil and actors.strayRule() then guard.entry('actors.strayFight', actors.strayFight, obj) end -- finding 1796
    local cellKey = actors.noteCellOf(obj)
    if not cellKey then return end
    if not actors.isHolderOf(cellKey) then
        -- Not ours to say -- except "it now fights ME", the result of a taunt or of resisting
        -- arrest, which happens on this client and nowhere else. The server admits it from the
        -- player who was just talking to the NPC (worldstate.ts), and the holder starts the fight.
        -- NEVER FROM THE PEER (#430): its dummy body talks to nobody, and a slaughterfish that
        -- drifts into the next cell to bite it produced this claim per frame, refused per frame.
        local own = deps.ownIdFn and deps.ownIdFn() or nil
        if foeId == nil or foeId ~= own or (mp.isSystem()) then return end
        -- ONLY FROM THE CONVERSATION (s171). The holder's own fight reaches this puppet as
        -- MP_ActorAI and stacks a Combat package on it; companion.lua then read that package
        -- back and claimed it as ours -- refused by the server, every time a creature engaged.
        if not talkingTo(obj) then return end
        local c = actors.talkClaim -- claimed as the talk ended: companion.lua's look a second later is the same fight
        if c and c.id == obj.id and core.getRealTime() - c.at < 3 then actors.talkClaim = nil; return end
    end
    local body = { cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0, combat = foeId or false, again = again == true or nil }
    if target ~= nil and mp.isSystem() then
        for _, o in ipairs(others or {}) do
            local okO, id = pcall(function() return o:isValid() and deps.playerIdOf and deps.playerIdOf(o) or nil end)
            if okO and id ~= nil and id ~= foeId and #(body.also or {}) < 512 then
                body.also = body.also or {}
                body.also[#body.also + 1] = id
            end
        end
    end
    -- OT3-679: A FORK'S COPY has no content ref and no net id, so withAddr named nothing and its
    -- fight never left the peer: on its player's screen the copy (their copy of the original)
    -- swung with no Combat package, so rest stayed open mid-fight and no battle music played.
    -- It goes as its original plus `vphase`, as knockoutTick does; the server relays it to that
    -- phase only, without `vphase`, and says `combat = false` when the copy is retired.
    local vOrig = variants.originalOf and variants.originalOf(obj) or nil
    if vOrig then
        actors.filedWithFight(body, obj)
        body.ref = vOrig
        body.vphase = variants.phaseOf(obj)
    else
        body = withAddr(body, obj)
    end
    -- #351: a non-player foe (an NPC against a companion, creature against NPC). `combat` stays
    -- false -- the server's combatOf and the taunt claim are about PLAYER foes -- and the foe's
    -- own address rides beside it, so a client's AI-off puppet can hold a Combat package too and
    -- the engine's battle music (any actor with a combat target near the player) plays.
    if body and foeId == nil and target ~= nil then
        local okF, foeAddr = pcall(function()
            if not target:isValid() or types.Player.objectIsInstance(target) then return nil end
            -- OT3-679: a copy fighting another copy (a fork's ally): named by its original, which
            -- is the object the phase's viewers hold for it.
            local fo = variants.originalOf and variants.originalOf(target) or nil
            if fo then return { ref = fo } end
            return actorAddr(target)
        end)
        if okF and foeAddr then
            body.foeRef = foeAddr.ref
            body.foeNet = foeAddr.net
        end
    end
    if body then mp.sendEvent('ActorAI', body) end
end

-- SCRIPTED TRAVEL. "AITravel x y z" from a dialogue result OR a world script (Fargoth's
-- lookoutScript walks him to the stump when the journal, the hour and GetDistance Player say so --
-- none of which the peer's dummy player ever meets) stacks Travel on the player's puppet; the
-- holder's copy never moves. The holder reports its own travel too (it is authoritative); a
-- non-holder reports a CHANGE of its puppet's travel -- on an AI-off puppet the only way the
-- active package changes IS a script -- except the two things that are not ours to claim: the
-- package the record carried when the puppet was first read (`initial`), and the one the holder
-- relayed (appliedTravel). worldstate.ts admits it from a human near the cell, within two cells of
-- the NPC, and rate-bounded when there is no conversation.
local appliedTravel = {} -- refKey -> "x,y,z" of the Travel the holder's relay last stacked here
local function travelKeyOf(x, y, z) return string.format('%.0f,%.0f,%.0f', x, y or 0, z or 0) end
function actors.noteTravel(obj, dest, initial)
    if not (obj and obj:isValid()) or type(dest) ~= 'table' or type(dest.x) ~= 'number' then return end
    local cellKey = actors.noteCellOf(obj)
    if not cellKey then return end
    -- OT3-278 (state F8): on the holder, a destination the RECORD did not carry is a script's
    -- order, kept for the snapshot so a peer restart does not drop it.
    if actors.isHolderOf(cellKey) and initial ~= true then
        local key = refKeyOf(obj)
        if key then holderTravel[key] = { x = dest.x, y = dest.y or 0, z = dest.z or 0 } end
    end
    if not actors.isHolderOf(cellKey) then
        if initial == true and not talkingTo(obj) then return end
        if appliedTravel[refKeyOf(obj)] == travelKeyOf(dest.x, dest.y, dest.z) then return end
    end
    local body = withAddrOrFork({
        cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0,
        travel ={ x = dest.x, y = dest.y or 0, z = dest.z or 0, sneak = mp.isForceSneaking and mp.isForceSneaking(obj) or nil },
    }, obj)
    if not body then return end
    if actors.isHolderOf(cellKey) then mp.sendEvent('ActorAI', body) else outbox.send('ActorAI', body) end -- finding 1442
end

-- SCRIPTED TELEPORT (backlog 216). "PositionCell" from a player-gated script (GetDistance
-- Player, OnActivate, a dialogue result) moved an AI-off puppet on this client; the holder's
-- real actor never moved -- Dagoth Ur stayed out of the Heart chamber on the peer, Mehra never
-- reached the Ghostgate for the guest. The engine notes the move (mwmp/puppets.hpp) under the
-- cell the actor is LEAVING, the one somebody holds; the holder teleports the real one. The
-- holder itself says nothing: its move is the authoritative one and streams out as a pose.
-- 1.7.1: a SETTLING move (count 0: SetPos runs, a script's per-frame Move/MoveWorld) is held
-- per actor and sent once it has not moved for POSITION_SETTLE_S -- the server allows five
-- position claims a minute, and a script walking an NPC a frame at a time would spend them in
-- a tenth of a second and then lose the move that mattered: where it stopped. The cell key of
-- the FIRST held note is kept (the cell somebody holds); position and facing are the latest.
local POSITION_SETTLE_S = 0.5
actors.settlingMoves = {} -- obj.id -> { obj, cellName, pos, at }
function actors.notePosition(obj, cellName, pos, now)
    if not (obj and obj:isValid()) or type(pos) ~= 'table' or type(pos.x) ~= 'number' then return end
    if pos.count == 0 and now == nil then
        local held = actors.settlingMoves[obj.id]
        local first = held and held.pos.cellKey or pos.cellKey
        actors.settlingMoves[obj.id] = { obj = obj, cellName = cellName,
            pos = { x = pos.x, y = pos.y, z = pos.z, rotZ = pos.rotZ, cellKey = first }, at = core.getRealTime() }
        return
    end
    local cellKey = type(pos.cellKey) == 'string' and pos.cellKey ~= '' and pos.cellKey or actors.cellKeyOfObj(obj)
    if not cellKey or actors.isHolderOf(cellKey) then return end
    local body = withAddr({
        cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0,
        position = { cell = tostring(cellName or ''), x = pos.x, y = pos.y or 0, z = pos.z or 0,
            rotZ = type(pos.rotZ) == 'number' and pos.rotZ or nil },
    }, obj)
    if body then mp.sendEvent('ActorAI', body) end
end

function actors.flushSettlingMoves(now)
    for id, m in pairs(actors.settlingMoves) do
        if now - m.at >= POSITION_SETTLE_S then
            actors.settlingMoves[id] = nil
            actors.notePosition(m.obj, m.cellName, m.pos, now)
        end
    end
end

-- SCRIPTED SAY (backlog 217). "Say" from a script the peer runs (Dagoth Ur's lines) played to
-- the peer's headless engine and nobody else. The engine notes it (mwscript OpSay -> ScriptNote
-- 'say', file as recordId, subtitle as cellName); the holder relays, puppets play the line.
function actors.noteSay(n)
    local obj = n.ref
    local cellKey = type(n.cellKey) == 'string' and n.cellKey ~= '' and n.cellKey or nil
    if obj and obj:isValid() and cellKey then cellKey = actors.noteCellOf(obj, cellKey) end
    if not (obj and obj:isValid() and cellKey and held[cellKey] and type(n.recordId) == 'string') then return end
    local body = withAddrOrFork({ cellKey = cellKey, epoch = held[cellKey].epoch, file = n.recordId, text = n.cellName }, obj)
    if body then mp.sendEvent('ActorSay', body) end
end

-- AI PACKAGE DONE (backlog 221). GetAiPackageDone reads a one-frame flag the AI sets when
-- its top package finishes; a puppet's AI never runs, so a client-side poller (Fargoth's
-- lookout, HentusTravel) waited forever. The holder's engine notes the completion; the flag
-- is written onto the puppet, sticky until its AI resumes.
function actors.noteAiDone(n)
    local obj = n.ref
    local cellKey = type(n.cellKey) == 'string' and n.cellKey ~= '' and n.cellKey or nil
    if obj and obj:isValid() and cellKey then cellKey = actors.noteCellOf(obj, cellKey) end
    if not (obj and obj:isValid() and cellKey and held[cellKey]) then return end
    -- Finding 1064: and which package it was (AiPackageTypeId), for the script that asks that first.
    local pkg = tonumber(n.count)
    if pkg == 2 or pkg == 3 then actors.endWalk(obj) end
    local body = withAddrOrFork({ cellKey = cellKey, epoch = held[cellKey].epoch, done = true, pkg = pkg }, obj)
    if body then mp.sendEvent('ActorAI', body) end
end

-- crime-law F4: playerId -> { refKey -> witness } fighting that thief over a client claim.
actors.crimeWitnesses = {}
-- That player's crimes are paid: each witness stops fighting THAT body (a fight with anyone
-- else goes on: companion.lua MP_ScriptOrderSelf stopcombat). Returns how many were told.
actors.finesPaid = {} -- finding 1868: playerId -> how many of their fines this simulator has heard of
function actors.calmCrimeWitnesses(playerId, body)
    actors.finesPaid[playerId] = (actors.finesPaid[playerId] or 0) + 1
    local list = actors.crimeWitnesses[playerId]
    actors.crimeWitnesses[playerId] = nil
    actors.crimePursuers[playerId] = nil -- OT3-1063 (015): no longer alarmed about them
    actors.mindGen = actors.mindGen + 1
    if not (list and body) then return 0 end
    local n = 0
    for _, w in pairs(list) do
        local ok = pcall(function()
            if w:isValid() then w:sendEvent('MP_ScriptOrderSelf', { kind = 'stopcombat', target = body }) end
        end)
        if ok then n = n + 1 end
    end
    return n
end

-- A WITNESS PICKED A FIGHT OVER A CRIME (backlog 146). Theft and trespass are judged on the
-- thief's client, where the victim is an AI-off puppet: commitCrime started combat on a body
-- that never executes it, so a Fight-70 NPC that would attack a thief just barked. Claimed to
-- the holder like a taunt's combat result; the server admits it because it names ourselves.
-- `pursue`: a guard that would ARREST (AiPursue) rather than fight -- a small crime's chase.
-- `seen` (finding 1868): this one saw a crime of ours. False: a quest's script or line sent them at us, and no fine is about
-- that. Said either way: a page that says nothing is an older one.
function actors.noteCrimeCombat(n, pursue, seen)
    local obj = n.ref
    local cellKey = type(n.cellKey) == 'string' and n.cellKey ~= '' and n.cellKey or nil
    local me = deps and deps.ownIdFn and deps.ownIdFn()
    if not (obj and obj:isValid() and cellKey and me) or held[cellKey] then return end
    -- Once per witness and reaction: a barrel emptied in front of a guard is one crime an item, and
    -- the server takes five claims a minute (finding 561: the engine's copy no longer remembers it).
    local claimed = actors.crimeClaimedAt or {}
    actors.crimeClaimedAt = claimed
    local now, key = core.getRealTime(), refKeyOf(obj) .. (pursue and '|pursue' or seen and '|combat' or '|script')
    if claimed[key] and now - claimed[key] < 10 then return end
    claimed[key] = now
    local body = withAddr({ cellKey = cellKey, epoch = actors.epochOf(cellKey) or 0, combat = me, crime = true,
        pursue = pursue == true or nil, seen = seen == true }, obj)
    if body then mp.sendEvent('ActorAI', body) end
end

-- OT3-278: A COMBAT VOICE THE HOLDER'S ENGINE PICKED (player.lua DialogueResponse, peer only).
-- Same road as a scripted Say; at most one per actor per VOICE_GAP_S so a swing-by-swing roll
-- cannot flood the cell. Never a player's avatar (their own engine voices them).
local VOICE_GAP_S = 2
local voiceAt = {}
-- OT3-510: refKey -> { about = playerId, at }: a witness told to shout "Thief!" (MP_CrimeShout)
-- whose line has not come back from the engine yet.
local THIEF_PENDING_S = 2
local thiefSeen = { 0, 0 } -- viewer: { relayed thief lines played, ones about ourselves skipped }
local pendingThief = {}
function actors.noteVoice(d)
    local obj = type(d) == 'table' and d.actor or nil
    if not (mp.isSystem() and obj and obj:isValid() and type(d.file) == 'string') then return end
    if deps and deps.playerIdOf and deps.playerIdOf(obj) ~= nil then return end
    local cellKey = actors.noteCellOf(obj)
    if not (cellKey and held[cellKey]) then return end
    local now = core.getRealTime()
    local key = refKeyOf(obj)
    local about = nil
    if d.rec == 'thief' or d.rec == 'intruder' then
        -- Only the shout the server asked for (and whose thief already heard their own).
        local p = pendingThief[key]
        pendingThief[key] = nil
        if not (p and now - p.at <= THIEF_PENDING_S) then return end
        about = p.about
        print(string.format('[mp] thief shout: %s says it about #%s', tostring(obj.recordId), tostring(about)))
    end
    -- The gap is for the AI's own rolls; the shout the server asked for is already one per
    -- raise, and the witness picking its fight with the thief has just rolled an 'attack'.
    if about == nil and voiceAt[key] and now - voiceAt[key] < VOICE_GAP_S then return end
    voiceAt[key] = now
    local body = withAddrOrFork({ cellKey = cellKey, epoch = held[cellKey].epoch, file = d.file,
        text = type(d.text) == 'string' and d.text or nil, voice = true, about = about }, obj)
    if body then mp.sendEvent('ActorSay', body) end
end

-- Finding 537: a shot one of our NPCs or creatures loosed (combat.lua pollLaunches, peer only), for
-- every screen that shows it. A fork's copy's goes to its own phase, as its voice does.
-- Finding 538: also a spell it starts (`event` = 'ActorCast').
function actors.noteShot(obj, shot, event)
    if not (mp.isSystem() and obj and obj:isValid()) then return end
    if deps and deps.playerIdOf and deps.playerIdOf(obj) ~= nil then return end
    local cellKey = actors.noteCellOf(obj)
    if not (cellKey and held[cellKey]) then return end
    shot.cellKey, shot.epoch = cellKey, held[cellKey].epoch
    local body = withAddrOrFork(shot, obj)
    if body then mp.sendEvent(event or 'ActorProjectile', body) end
end

-- OT3-510: "THIEF!" FOR THE BYSTANDERS. A theft is judged on the thief's own client, where its
-- witness shouted to that player alone. The server, seeing the theft's bounty raise, asks the
-- peer: the NPC nearest that player's avatar here (within fAlarmRadius, alive, not a player's
-- body) says 'thief', its engine picks the line (DialogueManager::say), and the line comes back
-- through player.lua DialogueResponse -> noteVoice as an ordinary ActorSay for every viewer.
actors.handlers.MP_CrimeShout = function(data)
    if not (mp.isSystem() and type(data) == 'table' and type(data.byId) == 'number') then return end
    local thief = deps and deps.playerObjOf and deps.playerObjOf(data.byId) or nil
    if not (thief and thief:isValid()) then
        print('[mp] thief shout for #' .. tostring(data.byId) .. ': no avatar here')
        return
    end
    local cellKey = actors.cellKeyOfObj(thief)
    if not (cellKey and held[cellKey]) then
        print('[mp] thief shout for #' .. tostring(data.byId) .. ': cell ' .. tostring(cellKey) .. ' not held here')
        return
    end
    local now = core.getRealTime()
    for k, p in pairs(pendingThief) do if now - p.at > THIEF_PENDING_S then pendingThief[k] = nil end end
    local radius = tonumber(core.getGMST('fAlarmRadius')) or 2000
    -- OT3-1063 (finding 200): NEVER THE THIEF'S OWN SIDE. The nearest NPC to a player is most often
    -- their companion (or a party friend's), standing at their shoulder: it shouted "Thief!" at its
    -- own leader for everyone. In single player a follower is no witness (canReportCrime), and since
    -- finding 022 neither is a party member's companion; the bystander shout follows the same rule.
    local leaderOf = actors.followerLeaders()
    local okP, parties = pcall(function()
        return forkrule.partiesFrom(require('openmw.storage').globalSection('mpStory'))
    end)
    if not okP then parties = {} end
    local best, bestD = nil, nil
    -- Finding 2661: a lock picked before its owner's eyes. "Intruder" is said by those who report a crime (reportCrime).
    local intruder = data.kind == 'trespass'
    for _, obj in ipairs(cellActors(cellKey)) do
        local ok, d = pcall(function()
            if not types.NPC.objectIsInstance(obj) or types.Actor.isDead(obj) then return nil end
            if intruder and types.Actor.stats.ai.alarm(obj).base < 100 then return nil end
            if deps.playerIdOf and deps.playerIdOf(obj) ~= nil then return nil end
            local leader = leaderOf[obj.id]
            if leader ~= nil and forkrule.friendlyBy({ leader }, data.byId, parties) ~= nil then return nil end
            return (obj.position - thief.position):length()
        end)
        if ok and d and d <= radius and (not bestD or d < bestD) then best, bestD = obj, d end
    end
    if not best then
        print('[mp] thief shout for #' .. tostring(data.byId) .. ': no live NPC within ' .. tostring(radius) .. ' u')
        return
    end
    print(string.format('[mp] thief shout for #%s: %s at %.0f u', tostring(data.byId), tostring(best.recordId), bestD))
    pendingThief[refKeyOf(best)] = { about = data.byId, at = now }
    -- OT3-842: the shout cuts the witness's current line. DialogueManager::say skips an actor
    -- already speaking, and since OT3-786 the peer's silent line lasts its length (8 s when the
    -- file does not say): the witness whose crime fight the thief's client just claimed says
    -- 'attack' (MechanicsManager::startCombat), so the 'thief' asked for here was skipped and
    -- no bystander heard it. OT3-880: the cut happens in mp.say's queued action, right before
    -- the say, not here: the claimed fight (ActorAI, a frame before this) is a LOCAL event
    -- (StartAIPackage), and an update hands out the global events first and the local ones
    -- after, so its 'attack' started after a check made here and before the say (s525 at 8f7a1778 and 75690b46: 'arrille at 117 u', no 'mid-line', never 'says it
    -- about'). Only the peer runs this, and its lines are silent.
    pcall(mp.say, best, intruder and 'intruder' or 'thief', true)
end

-- Viewer side of the gate above: relayed combat voices seen (session) and per NPC (last time).
local VOICE_HOLD_S = 10
local relayedVoices = false
local relayedAt = {}
function actors.mayRollVoice(obj, now)
    if relayedVoices then return false end
    local at = relayedAt[refKeyOf(obj)]
    return not (at and now - at < VOICE_HOLD_S)
end
function actors.noteRelayedVoice(obj, now)
    relayedVoices = true
    relayedAt[refKeyOf(obj)] = now
end

-- OT3-720 (s761): relayed lines heard here, by record id ("id=n;id=n"), for the scenarios.
local saysHeard, saysHeardN = {}, 0
local function countSay(obj)
    local rid = tostring(obj.recordId or '?')
    if saysHeard[rid] == nil then
        if saysHeardN >= 64 then return end
        saysHeardN = saysHeardN + 1
    end
    saysHeard[rid] = (saysHeard[rid] or 0) + 1
    local parts = {}
    for k, n in pairs(saysHeard) do parts[#parts + 1] = k .. '=' .. n end
    table.sort(parts)
    pcall(mp.set, 'saysHeard', table.concat(parts, ';'))
end

actors.handlers.MP_ActorSay = function(data)
    local obj = actorOf(data)
    if not obj or not puppetActors[refKeyOf(obj)] or type(data.file) ~= 'string' then return end
    countSay(obj)
    -- OT3-510: a "Thief!" about us: our own engine's witness already shouted it at our theft.
    -- Counted for the scenarios (s525): thiefSays heard here, thiefOwnSkipped about ourselves.
    if data.about ~= nil then
        local own = deps and deps.ownIdFn and data.about == deps.ownIdFn()
        thiefSeen[own and 2 or 1] = thiefSeen[own and 2 or 1] + 1
        pcall(mp.set, own and 'thiefOwnSkipped' or 'thiefSays', tostring(thiefSeen[own and 2 or 1]))
        if own then return end
    end
    if data.voice == true then
        actors.noteRelayedVoice(obj, core.getRealTime())
        -- Finding 2906: WHO IS SPEAKING ALREADY SAYS NOTHING MORE (DialogueManager::say, the same rule). Our own engine begins
        -- their line at once (the fight our crime or taunt started, their dying words) and the simulator rolls one for the same
        -- moment: that came a round trip later, cut the first short and began anew. A script's Say cuts in, as in the original,
        -- and so does the "Thief!" the server asked for.
        local okS, speaking = pcall(core.sound.isSayActive, obj)
        local held = data.about == nil and okS and speaking == true
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        print(string.format('[mp] voice told for "%s": %s', tostring(obj.recordId), held and 'speaking already' or 'begun')) -- s2492
        -- @testhook end
        if held then return end
    end
    pcall(core.sound.say, data.file, obj, (type(data.text) == 'string' and data.text ~= '') and data.text or nil)
end

-- Finding 1442 (peer): WHO AGREED TO COME ALONG AS THE LINE DIED STARTS FROM WHERE THEY ARE. The engine starts a Follow only
-- with its leader near (about 600 u) and in sight, which a talk always is; said again after a dead line, its player may
-- have run on for seconds, and the NPC stood there for good. The server names such an order ahead of it (`late`); for a
-- minute (the player's body may come later, or be made anew) it starts already active, in the player's cell or one beside it.
actors.lateFollows, actors.LATE_FOLLOW_S = {}, 60 -- refKey of the original -> { id = the player, till = }
function actors.startsNow(obj, target)
    local key = refKeyOf(variants.originalOf(obj) or obj)
    local w = actors.lateFollows[key]
    if not w then return nil end
    if core.getRealTime() > w.till then actors.lateFollows[key] = nil return nil end
    local body = deps.playerObjOf and deps.playerObjOf(w.id) or nil
    if not body or body.id ~= target.id then return nil end
    local ok, near = pcall(function() return shared.cellsVisible(shared.cellKeyOf(obj.cell), shared.cellKeyOf(target.cell)) end)
    return ok and near or nil
end

local function aimAt(obj, target, escort)
    local led = type(escort) == 'table' and escort.follow ~= true -- finding 1064: else it follows, with an end or without
    local now = mp.isSystem() and not led and actors.startsNow(obj, target) or nil
    if mp.isSystem() then
        local okd, d = pcall(function() return (obj.position - target.position):length() end)
        print(string.format('[mp] aimAt %s -> %s at %.0f u (escort=%s%s%s)', tostring(obj.recordId), tostring(target.recordId),
            okd and d or -1, tostring(led), type(escort) == 'table' and not led and ', to a place' or '', now and ', from there' or ''))
    end
    pcall(function() obj:sendEvent('StartAIPackage', shared.walkPackage(target, escort, now)) end)
end

-- ...and the receiving half. The target is resolved LOCALLY: the player who recruited them
-- gets their own avatar, everyone else gets the puppet standing in for that person. Applied
-- by sending the actor a StartAIPackage event, because AI packages can only be started from
-- the actor's own local script -- the same asymmetry that made this a client gap.
-- playerId -> { refKey -> actor }. Companions of each player, as told by MP_ActorAI. The
-- engine carries a follower through a door only when it follows a PLAYER; on the peer the
-- target is an avatar (an NPC), so the follower would stop at the door and the player would
-- walk on alone. global.lua's MP_PlayerCellChange moves these along with the avatar.
local followersOf = {}

function actors.followersOf(playerId)
    return followersOf[playerId] or {}
end

-- Finding 1064 (the simulator): it has come to the place it was going to, and stays there: not taken through the next door with
-- its leader, nor set on its way again when the leader's body is made anew. One that follows for good is never "done".
function actors.endWalk(obj)
    for _, list in pairs(followersOf) do
        for key, f in pairs(list) do
            if type(f.escort) == 'table' and f.obj:isValid() and f.obj.id == obj.id then list[key] = nil end
        end
    end
end

-- Finding 976: A DUEL ACROSS TWO WORLDS IS THE COMPANION'S TOO. The two players carry one shared key while
-- they may fight (finding 970, global.lua applyAvatarPhase); a quest companion who stands in its leader's
-- version of the place only had none, so it and the opponent walked through each other's blows. `able`
-- = avatars.lua pvpAble, {[player id string] = true}. Again each second: a cell's tags are set whole
-- (objects.lua applyPhaseRefs), and companions come and go. An untagged one meets everybody already.
-- Finding 2105: AND THE ENEMY ONLY ITS LEADER HAS IS THE COMPANION'S TOO. An assassin in the night, a script's ambush stand under
-- `own:<world>` (finding 120), which the leader's body carries while one lives; the companion stood by and watched. `owns` =
-- global.lua avatarOwn, {[player id] = {keys}}. Only its own leader's: a stranger's private enemy it still never meets.
local lent = {} -- obj.id -> { obj, keys = { [key] = true } }: what was added here, and nothing that was the body's own
function actors.tagDuelCompanions(able, owns)
    if not (mp.isSystem() and mp.refPhases and mp.setRefPhases) then return end
    owns = owns or {}
    if next(able) == nil and next(owns) == nil and next(lent) == nil then return end
    local now = {}
    local function tag(obj, add)
        pcall(function()
            if not obj:isValid() then return end
            local keys, had, out, has = mp.refPhases(obj), lent[obj.id] and lent[obj.id].keys or {}, {}, {}
            if type(keys) ~= 'table' or #keys == 0 then return end
            for _, k in ipairs(keys) do if not had[k] then out[#out + 1] = k; has[k] = true end end
            if #out == 0 then return end
            local given
            for _, k in ipairs(add) do
                if not has[k] then out[#out + 1] = k; given = given or {}; given[k] = true end
            end
            if given then now[obj.id] = { obj = obj, keys = given } end
            if table.concat(out, ' ') ~= table.concat(keys, ' ') then mp.setRefPhases(obj, out) end
        end)
    end
    local leaders = {}
    for pid in pairs(able) do leaders[tonumber(pid) or pid] = true end
    for pid in pairs(owns) do leaders[tonumber(pid) or pid] = true end
    for pid in pairs(leaders) do
        local add = able[string.format('%.0f', pid)] and { 'pvp' } or {}
        for _, k in ipairs(owns[pid] or {}) do add[#add + 1] = k end
        for _, f in pairs(actors.followersOf(pid)) do tag(f.obj, add) end
    end
    for id, l in pairs(lent) do if not now[id] then tag(l.obj, {}) end end
    lent = now
end

-- ...to a companion here, or to what it summoned (inheritSpawnerPhases).
function actors.lentKeys(obj)
    local l, s = lent[obj.id], spawnTags[obj.id]
    return l and l.keys or s and s.lent or nil
end

-- OT3-1063 (finding 200): object id -> the player id each tracked companion follows or escorts.
function actors.followerLeaders()
    local out = {}
    for pid, list in pairs(followersOf) do
        for _, f in pairs(list) do
            local okf, fid = pcall(function() return f.obj and f.obj:isValid() and f.obj.id end)
            if okf and fid then out[fid] = pid end
        end
    end
    return out
end

-- OT3-1063 (finding 049): A COPY THIS ENGINE MOVED AWAY, WHICH THE WORLD SAYS IS NOT AWAY ANY MORE.
-- The server files a content actor away from home under both cells (finding 048: `away` in its home
-- cell's state, `visitors` in the state of the cell it stands in) and clears both when it walks back
-- home. A client hears that walk back only while it is near one of the two cells: one that saw the
-- companion leave (or carried its copy out on an `away` row) and was elsewhere when it came back kept
-- its copy in the house for the rest of the session. Back on the street, the companion the holder
-- streams there was missing (its poses went to the inactive copy indoors and were dropped, OT3-840);
-- in the house, a frozen copy stood where nobody was. So the state of either cell, naming no row for
-- a copy this engine has away from home, sends that copy home, to the spot the content files give
-- it; the holder's poses take it from there. `filed` = object ids the state names (visitors, away)
-- or that a quest relocated for this character (objects.lua `relocated`). Not on a holder (it saw
-- every crossing of the cells it holds and its own reports race the rows), never a phase's move
-- (phaseMoved), never this player's own follower (its engine walks it through doors itself, ahead
-- of the holder's report).
actors.phaseMoved = {} -- refKey -> true (a field, not a local: this chunk is near the local limit)
-- OT3-1378: WHY A COPY WAS NOT SENT HOME, said once per actor per (check, cell state) so the next s1338
-- run names the check without flooding the log. key -> the last line said for it.
actors.homeSkipSaid = {}
function actors.homeSkip(key, line)
    if actors.homeSkipSaid[key] == line then return end
    if actors.homeSkipSaid[key] == nil then
        local n = 0
        for _ in pairs(actors.homeSkipSaid) do n = n + 1 end
        if n >= 512 then actors.homeSkipSaid = {} end
    end
    actors.homeSkipSaid[key] = line
    print('[mp] home check: ' .. line)
end
-- OT3-1378: A COPY MID-TELEPORT IS NOT GONE. A non-player teleport zeroes the object's count until the
-- end of the frame (retry.lua). The carry of a cell state's `away` / `visitors` row (carryAway) and
-- this check run in the SAME WorldCellState handler, so the check met every copy it had just carried
-- at count 0 and dropped it from leftHome as invalid, silently: the copy stood away from home and no
-- later state could send it home (s1338 releases 7c and 8: B's "(away)" carry, then nothing). Only an
-- object that is no longer valid leaves leftHome; one at count 0 is skipped this time and kept.
function actors.homeUnlessFiled(cellKey, filed)
    if type(cellKey) ~= 'string' then
        actors.homeSkip('*cellKey', 'no cell key (' .. tostring(cellKey) .. ')')
        return 0
    end
    if next(held) ~= nil then
        local hk = next(held)
        actors.homeSkip('*held', 'this engine holds cells (' .. tostring(hk) .. ' ...): nothing is sent home')
        return 0
    end
    filed = type(filed) == 'table' and filed or {}
    local here = string.lower(cellKey)
    local own = deps and deps.ownIdFn and deps.ownIdFn() or nil
    local mine = own ~= nil and followersOf[own] or {}
    local n = 0
    for key, obj in pairs(leftHome) do
        local rid = '?'
        pcall(function() rid = tostring(obj.recordId) end)
        local tag = string.format('%s (%s): ', rid, key)
        if obj == true then
            actors.homeSkip(key, tag .. 'no object kept')
        elseif actors.phaseMoved[key] then
            actors.homeSkip(key, tag .. 'a phase\'s move (phaseMoved)')
        elseif mine[key] then
            actors.homeSkip(key, tag .. 'this player\'s own follower (own=' .. tostring(own) .. ')')
        else
            local okV, valid = pcall(function() return obj:isValid() end)
            local okC, count = pcall(function() return obj.count end)
            if not (okV and valid) then
                leftHome[key] = nil
                actors.homeSkip(key, tag .. 'no longer valid: forgotten')
            elseif not (okC and type(count) == 'number' and count > 0) then
                actors.homeSkip(key, tag .. 'count ' .. tostring(count) .. ' (mid-teleport): kept, not judged now')
            elseif filed[obj.id] then
                actors.homeSkip(key, tag .. 'filed by the state of ' .. here .. ' (visitors/away/relocated)')
            elseif not obj.contentFile then
                actors.homeSkip(key, tag .. 'no content file')
            elseif retry.pendingTeleport(obj) then
                actors.homeSkip(key, tag .. 'a teleport is pending')
            else
                local ok, cur, home = pcall(function() return shared.cellKeyOf(obj.cell), shared.cellKeyOf(obj.startingCell) end)
                if ok and cur and home and string.lower(cur) ~= string.lower(home)
                    and (string.lower(cur) == here or string.lower(home) == here) then
                    if actors.sendHome(obj, 'not filed away') then n = n + 1 end
                elseif not (ok and cur and home) or string.lower(cur) == string.lower(home) then
                    -- (a state of a cell that is neither its home nor where it stands is not its business: not said)
                    actors.homeSkip(key, tag .. string.format('cell compare (ok=%s cur=%s home=%s, state %s)',
                        tostring(ok), tostring(cur), tostring(home), here))
                end
            end
        end
    end
    return n
end
-- Puts `obj` back where the content files load it (its starting cell, spot and facing).
function actors.sendHome(obj, why)
    local key = refKeyOf(obj)
    local ok, sc, sp, sr = pcall(function() return obj.startingCell, obj.startingPosition, obj.startingRotation end)
    if not (ok and sc and sp) then
        actors.homeSkip(key, 'sendHome ' .. key .. ': no starting cell or spot (' .. tostring(sc) .. ', ' .. tostring(sp) .. ')')
        return false
    end
    local homeKey = shared.cellKeyOf(sc)
    if type(homeKey) ~= 'string' then actors.homeSkip(key, 'sendHome ' .. key .. ': no home cell key'); return false end
    local p = puppetActors[key]
    if p then
        actors.dropRelayedFx(key, p.obj) -- OT3-1453
        pcall(function() p.obj:sendEvent('MP_Detach', {}) end)
        puppetActors[key] = nil
    end
    leftHome[key] = nil
    -- Finding 3852: on its way, and the next pose comes first: filed where it still stood, one who had died there in a friend's story was asked
    -- after in that cell's record and never in its home's, and lay dead at home on this page.
    movedTo[key] = { cellKey = homeKey, frame = frameNo }
    local cellArg = homeKey:match('^%-?%d+,%-?%d+$') and '' or homeKey
    print(string.format('[mp] actor %s (%s) is not away from its home any more: sent home to %s from %s (%s)',
        tostring(obj.recordId), key, homeKey, tostring(shared.cellKeyOf(obj.cell)), tostring(why)))
    return retry.teleport(obj, cellArg, sp, nil, sr and { rotation = sr } or nil)
end

-- Finding 1472, sim peer: a runner drew it over a border and left it there, out of everybody's sight. The server has filed it at home.
actors.handlers.MP_ActorGoHome = function(data)
    if not mp.isSystem() or type(data) ~= 'table' or type(data.cellKey) ~= 'string' then return end
    local obj = actorOf(data)
    if not obj then variants.loadCellStore(data.cellKey); obj = actorOf(data) end
    if not obj or actors.phaseMoved[refKeyOf(obj)] then return end
    local ok, at, to = pcall(function()
        if types.Actor.isDead(obj) or not obj.contentFile then return nil end
        return shared.cellKeyOf(obj.cell), obj.startingPosition
    end)
    if not (ok and at and to) or string.lower(at) == string.lower(data.cellKey) then return end
    if actors.sendHome(obj, 'left behind by who it ran after') and mp.setWanderHome then pcall(mp.setWanderHome, obj, to.x, to.y, to.z) end
end

-- Finding 773: the world we see has this NPC at home again (objects.lua takeHome). False: it stays where it is.
function actors.homeFromQuest(obj)
    local own = deps and deps.ownIdFn and deps.ownIdFn() or nil
    local mine = own ~= nil and followersOf[own] or {}
    if mine[refKeyOf(obj)] then return false end -- it walks with this player: the stream places it
    local ok, at, home = pcall(function() return shared.cellKeyOf(obj.cell), shared.cellKeyOf(obj.startingCell) end)
    if ok and at ~= nil and at == home then return true end
    return actors.sendHome(obj, 'no quest has it away')
end

-- KILL CREDIT FOR WHAT THE SERVER NEVER SEES. Melee, arrows and summons resolve here on the
-- peer, so the server's assist list (killeffects.ts) only knew relayed spells and the actor's
-- own targets. companion.lua reports each blow (mpActorHitBy, once a second per attacker); the
-- attacker is resolved to a PLAYER (their avatar, a summon of it, a follower of theirs) and the
-- set within HIT_CREDIT_S rides the actor's ActorDeath as `hitters`.
local HIT_CREDIT_S = 30
local hitBy = {} -- refKey -> {[playerId] = real time}
local hitByN = 0
-- OT3-715: the same blows name the actor's fighters to the server (ActorFought), which decides
-- whose engine may open the actor's scripted ForceGreeting. Once per FOUGHT_REPORT_S per player
-- and actor, and only for an actor with a local script (nothing else can force a greeting).
local FOUGHT_REPORT_S = 60
local foughtSent = { at = {}, n = 0 } -- "<refKey>|<playerId>" -> real time reported
function actors.playerOfHand(obj)
    if not obj then return nil end
    local okC, combatMod = pcall(require, 'scripts.mp.combat')
    local function avatarPid(o)
        return okC and combatMod.avatarPlayerOf and combatMod.avatarPlayerOf(o) or nil
    end
    local pid = avatarPid(obj)
    if pid then return pid end
    local okm, master = pcall(mp.summonerOf, obj)
    if okm and master then pid = avatarPid(master) if pid then return pid end end
    local okid, oid = pcall(function() return obj.id end)
    if okid then
        for leader, list in pairs(followersOf) do
            for _, f in pairs(list) do
                local okf, same = pcall(function() return f.obj and f.obj.id == oid end)
                if okf and same then return leader end
            end
        end
    end
    return nil
end
function actors.noteHitBy(actor, attacker, now)
    if not (actor and attacker) then return end
    local pid = actors.playerOfHand(attacker)
    if pid == nil then return end
    local key = refKeyOf(actor)
    if not hitBy[key] then
        if hitByN >= 2048 then hitBy, hitByN = {}, 0 end
        hitBy[key], hitByN = {}, hitByN + 1
    end
    hitBy[key][pid] = now or core.getRealTime()
    actors.reportBlow(actor, key, pid, hitBy[key][pid])
    actors.reportFought(actor, key, pid, hitBy[key][pid])
end
-- Finding 860 (peer): the server keeps who struck what as well. This list dies with the engine: after
-- a crash, a restart or a hand-over to another peer the kill credited only who had struck since. Every
-- actor, the first blow at once, then every BLOW_REPORT_S per player while the fight goes on.
local BLOW_REPORT_S = 5
local blowSent, blowSentN = {}, 0 -- refKey -> {[playerId] = real time reported}
-- The actor as the server knows it: a private copy goes as its original plus `vphase`.
local function struckAddr(actor)
    local orig, ck = variants.originalOf(actor)
    if orig then return { ref = orig, cellKey = ck, vphase = variants.phaseOf(actor) } end
    local addr = actorAddr(actor)
    if not addr then return nil end
    return { ref = addr.ref, net = addr.net, cellKey = cellKeyOf(actor.cell) }
end
function actors.reportBlow(actor, key, pid, now)
    if not mp.isSystem() then return end
    local sent = blowSent[key]
    if sent and sent[pid] and now - sent[pid] < BLOW_REPORT_S then return end
    local body = struckAddr(actor)
    if not (body and body.cellKey) then return end
    if not sent then
        if blowSentN >= 2048 then blowSent, blowSentN = {}, 0 end
        sent = {}
        blowSent[key], blowSentN = sent, blowSentN + 1
    end
    sent[pid] = now
    body.by = pid
    mp.sendEvent('ActorHitBy', body)
end
-- OT3-715 (peer): tell the server `pid` fought `actor` (see FOUGHT_REPORT_S). A fork's variant
-- goes as its original plus `vphase`, as a knockout does.
function actors.reportFought(actor, key, pid, now)
    if not mp.isSystem() then return end
    local sk = key .. '|' .. tostring(pid)
    local last = foughtSent.at[sk]
    if last and now - last < FOUGHT_REPORT_S then return end
    local okS, script = pcall(world.mwscript.getLocalScript, actor)
    if not (okS and script) then return end
    local body = struckAddr(actor)
    if not (body and body.cellKey) then return end
    body.by = pid
    body.script = script.recordId -- finding 1262: the server answers some scripts' OnPCHitMe
    if not last then
        if foughtSent.n >= 4096 then foughtSent.at, foughtSent.n = {}, 0 end
        foughtSent.n = foughtSent.n + 1
    end
    foughtSent.at[sk] = now
    mp.sendEvent('ActorFought', body)
end
function actors.hittersOf(actor, now)
    local key = refKeyOf(actor)
    local out = {}
    now = now or core.getRealTime()
    for pid, at in pairs(hitBy[key] or {}) do
        if now - at <= HIT_CREDIT_S then out[#out + 1] = pid end
    end
    table.sort(out)
    return out
end
-- OT3-451 (peer): the actors this engine knocked out since the last frame (actors.cpp, the frame
-- OnKnockout reads 1 here). Every client's puppet goes down too, so the server grants the
-- client-class OnKnockout (the Redoran duels) to the players who fought it -- `hitters`, the same
-- 30 s blow list as the death -- and never to a watcher. A fork's variant goes as its original
-- plus `vphase`. Drained every frame; nothing is kept.
function actors.knockoutTick()
    if not mp.isSystem() or not mp.takeKnockouts then return end
    local ok, list = pcall(mp.takeKnockouts)
    if not ok or type(list) ~= 'table' then return end
    for _, obj in ipairs(list) do
        pcall(function()
            if not obj:isValid() then return end
            local body
            local orig, ck = variants.originalOf(obj)
            if orig then
                body = { ref = orig, cellKey = ck, vphase = variants.phaseOf(obj) }
            else
                local addr = actorAddr(obj)
                if not addr then return end
                body = { ref = addr.ref, net = addr.net, cellKey = cellKeyOf(obj.cell) }
            end
            local h = actors.hittersOf(obj)
            body.hitters = #h > 0 and h or nil
            body.recordId = obj.recordId
            mp.sendEvent('PeerKnockout', body)
        end)
    end
end

function actors.forgetHits(actor)
    local key = refKeyOf(actor)
    if hitBy[key] then hitBy[key], hitByN = nil, hitByN - 1 end
    if blowSent[key] then blowSent[key], blowSentN = nil, blowSentN - 1 end
end

-- OT3-271: an escort's variant follows its player like a recruit (carried through doors with the
-- avatar by the list above). Keyed by the copy's own object id: the original keeps its entry.
local function followVariant(obj, playerId, escort)
    if not (obj and obj:isValid()) or playerId == nil then return end
    local turned = actors.turned[obj.id]
    if turned then turned.leader, turned.escort = playerId, escort return end -- when the fight is over
    local key = 'v:' .. tostring(obj.id)
    for _, list in pairs(followersOf) do list[key] = nil end
    followersOf[playerId] = followersOf[playerId] or {}
    followersOf[playerId][key] = { obj = obj, escort = escort }
    local target = deps and deps.playerObjOf and deps.playerObjOf(playerId) or nil
    if target then aimAt(obj, target, escort) end
end

-- OT3-3569 (rest of finding 525): A LINE TURNS A FOLLOWER ON THE FRIEND WHO SAYS IT. Two in one party stand by the one copy, which
-- follows A. In the original there is one player: the line sets him on the one he follows. Here B says it, he is on A's side, and
-- the engine lets no side of A's fight A's friend. So for this fight he follows nobody, and is on nobody's side, as one who fights his own
-- leader; when it is over he walks on with A, as his package under the fight did. The server alone says that a line did it (`turns`).
actors.turned, actors.TURN_BACK_S = {}, 5 -- the copy's object id -> { obj, leader, escort, at = when it last fought }
function actors.turnOn(obj, foe, playerId)
    if actors.turned[obj.id] or (mp.sidesMayFight and mp.sidesMayFight(obj, foe)) then return end
    local walk
    for leader, list in pairs(followersOf) do
        for key, f in pairs(list) do
            local okf, same = pcall(function() return f.obj and f.obj.id == obj.id end)
            if okf and same and leader ~= playerId then
                walk = { obj = obj, leader = leader, escort = f.escort, at = core.getRealTime() }
                list[key] = nil
            end
        end
    end
    if not walk then return end
    actors.turned[obj.id] = walk
    pcall(function() obj:sendEvent('RemoveAIPackages', 'Follow') end)
    pcall(function() obj:sendEvent('RemoveAIPackages', 'Escort') end)
    print(string.format('[mp] %s turns on player %s: no walk with player %s meanwhile', tostring(obj.recordId), tostring(playerId), tostring(walk.leader)))
end
function actors.turnBack(now)
    for id, w in pairs(actors.turned) do
        local ok, live = pcall(function() return w.obj:isValid() and not types.Actor.isDead(w.obj) end)
        if not (ok and live) then actors.turned[id] = nil
        elseif inCombat[refKeyOf(w.obj)] then w.at = now
        elseif now - w.at >= actors.TURN_BACK_S then
            actors.turned[id] = nil
            followVariant(w.obj, w.leader, w.escort)
        end
    end
end

-- The avatar body is REPLACED on a resurrect or an appearance change, and removed when the
-- player leaves; a Follow package aimed at the old object never finishes and the follower
-- stands still for good. Re-aim it at the new body, or release it when there is none.
function actors.refollow(playerId, target)
    for _, f in pairs(followersOf[playerId] or {}) do
        local obj = f.obj
        if obj:isValid() then
            if target then
                aimAt(obj, target, f.escort)
            else
                pcall(function() obj:sendEvent('RemoveAIPackages', 'Follow') end)
                pcall(function() obj:sendEvent('RemoveAIPackages', 'Escort') end)
            end
        end
    end
end

-- OT3-1063 (finding 084): A PLAYER'S SUMMONS COME THROUGH THE DOOR WITH THEM. On the peer the
-- avatar is an NPC to the engine, and a Lua teleport carries nobody (only ActionTeleport for THE
-- player gathers getActorsFollowing, which is where a summon's AiFollow puts it in vanilla). The
-- summoned Scamp or Atronach stayed at the door outside, its owner arrived alone. The summons of
-- `master` are the creatures in its cell the engine noted it summoning (mp.summonerOf). Peer
-- only; read BEFORE the master moves (its cell is the one they stand in).
-- OT3-1063 finding 749: and the creatures under its Command, whose package (AiFollow, commanded) follows
-- through doors as a summon's does. The spell names its caster; it holds the creature while its magnitude
-- reaches the creature's level (engine actors.cpp isCommanded). Humanoids are never commanded here (OT3-169).
function actors.commandedBy(creature, masterId)
    local ok, held = pcall(function()
        for _, spell in pairs(types.Actor.activeSpells(creature)) do
            if masterId == nil or spell.caster and spell.caster.id == masterId then
                for _, e in ipairs(spell.effects) do
                    if string.lower(tostring(e.id)) == 'commandcreature' and (e.magnitudeThisFrame or 0) >= types.Actor.stats.level(creature).current then return true end
                end
            end
        end
        return false
    end)
    return ok and held
end
-- Finding 2422: IT CROSSES A BORDER UNDER SOMEBODY'S COMMAND. The server files it as led off, and has it go home once
-- whoever led it is gone (finding 1472's way for an enemy a runner drew off).
function actors.isLed(obj)
    local ok, led = pcall(function() return types.Creature.objectIsInstance(obj) and actors.commandedBy(obj, nil) end)
    return ok and led or nil
end
function actors.summonsOf(master)
    local out = {}
    if not (master and mp.isSystem() and mp.summonerOf) then return out end
    local okI, mid = pcall(function() return master.id end)
    -- Finding 107: outdoors, the neighbouring exterior cells too. Vanilla gathers followers from
    -- every active cell within 800 u, so a Scamp a step across a border from a door (Seyda Neen,
    -- Balmora, Vivec) came along; the master's cell alone left it outside.
    local okC, cells = pcall(function()
        local c = master.cell
        if not c.isExterior then return { c } end
        local list = {}
        for dx = -1, 1 do
            for dy = -1, 1 do
                local n = (dx == 0 and dy == 0) and c or world.getExteriorCell(c.gridX + dx, c.gridY + dy)
                if n then list[#list + 1] = n end
            end
        end
        return list
    end)
    if not (okI and okC and cells) then return out end
    for _, cell in ipairs(cells) do
        local okL, list = pcall(function() return cell:getAll(types.Creature) end)
        for _, c in ipairs(okL and list or {}) do
            local okm, m = pcall(mp.summonerOf, c)
            if okm and m and m.id == mid or actors.commandedBy(c, mid) then out[#out + 1] = c end
        end
    end
    return out
end

-- Finding 1898: WHAT A BODY SUMMONED GOES WITH THE BODY. When the engine takes an actor out it ends the effects that have a
-- time to run (ActiveSpells::unloadActor) and their creatures with them; a worn thing with a constant summon is not one of
-- those, so each logout left a Golden Saint without a master, and the next body's ring made another. Not what it commands.
function actors.dismissSummons(master)
    if not (mp.isSystem() and mp.summonerOf) then return end
    local okI, mid = pcall(function() return master.id end)
    if not okI or mid == nil then return end
    local own = {}
    for _, c in ipairs(world.activeActors) do
        local ok, m = pcall(mp.summonerOf, c)
        if ok and m and m.id == mid then own[#own + 1] = c end
    end
    for _, c in ipairs(own) do retry.remove(c) end
end

-- OT3-1063 (finding 591): A SLEEP HEALS WHO TRAVELS WITH THE SLEEPER. Vanilla restores every NPC near
-- when the player sleeps, takes a strider or sits in jail; here the rest ran on the sleeper's client
-- alone, on copies, and the wounded guar or escort stayed wounded for good. The server sends the slept
-- hours of an accepted rest; the player's own followers sleep them too. Everyone else's NPCs do not:
-- the world did not rest.
actors.handlers.MP_FollowersRest = function(data)
    if not mp.isSystem() or type(data) ~= 'table' or data.id == nil then return end
    local hours = tonumber(data.hours)
    if not (hours and hours > 0) then return end
    local seen = {}
    for _, f in pairs(actors.followersOf(data.id)) do
        pcall(function()
            local o = f.obj
            if not (o and o:isValid()) or seen[o.id] then return end
            seen[o.id] = true
            mp.sleepRestore(o, hours)
        end)
    end
end

function actors.forgetFollowers(playerId)
    followersOf[playerId] = nil
    actors.finesPaid[playerId] = nil
    if actors.crimeWitnesses[playerId] or actors.crimePursuers[playerId] then -- finding 2021: nobody is alarmed about them now
        actors.crimeWitnesses[playerId], actors.crimePursuers[playerId] = nil, nil
        actors.mindGen = actors.mindGen + 1
    end
end

-- OT3-566: how far a talker's body may be from the NPC they park. A greeting starts within a few
-- hundred units and a scripted ForceGreeting inside one room; a cell is 8192 across.
-- (a module field, not a local: the chunk's local count is near the 5.4 compiler's limit)
actors.DIALOGUE_HOLD_REACH = 4096
-- Finding 703: "it has arrived" is said again with the cell's state to the one whose script sent it, and that
-- comes before the actor is a puppet here: kept until it is (actors.tick), or for DONE_WAIT_S. An order needs
-- a puppet too, so nothing can have been ordered meanwhile that this would answer.
actors.DONE_WAIT_S = 60
local doneWaiting = {} -- refKey -> { obj, till }
function actors.markAiDone(data, obj)
    if mp.isSystem() then return end
    local key = refKeyOf(obj)
    if puppetActors[key] then
        doneWaiting[key] = nil
        pcall(mp.setAiPackageDone, obj, tonumber(data.pkg)) -- finding 1064
    elseif not held[data.cellKey] then
        doneWaiting[key] = { obj = obj, pkg = tonumber(data.pkg), till = core.getRealTime() + actors.DONE_WAIT_S }
    end
end
function actors.drainDoneWaiting()
    local now = core.getRealTime()
    for key, w in pairs(doneWaiting) do
        if puppetActors[key] then
            doneWaiting[key] = nil
            pcall(mp.setAiPackageDone, puppetActors[key].obj or w.obj, w.pkg)
        elseif now > w.till then doneWaiting[key] = nil end
    end
end
-- Finding 708: THE SERVER SAYS WHO WALKS WITH US (phase/walktold.ts). After a login, and when a script's order began the walk, this page's
-- copy had no Follow: "wait here" took nothing off it, so nothing was reported and the companion kept following. The walk is put on
-- the copy once it is a puppet (it never runs here; a Follow on a body whose AI is on would walk it off), and counts as claimed, so
-- that its end goes out. One this page claimed itself has its package. `walks` false: over, and what was put here comes off again.
actors.toldWalks = {} -- refKey -> that copy: its Follow is from the server's word
actors.walkJustPut = {} -- refKey -> until when companion.lua's report of it is that word coming back
actors.walksWaiting = {} -- refKey -> { escort, till }
function actors.noteWalk(data, now)
    if mp.isSystem() or data.ref == nil then return end
    local key = refKeyOf(data.ref)
    actors.walksWaiting[key] = nil
    if data.walks == true then
        actors.walksWaiting[key] = { escort = data.escort, till = now + actors.DONE_WAIT_S }
        actors.walksWaitTick(now)
    elseif actors.toldWalks[key] then
        actors.dropFollowClaim({ ref = data.ref })
    end
end
-- A new session is told anew. A walk that ended on the server while the line was dead would stay on the copy, and the next "come along" were no
-- change. Not at the loss (reset): "wait here", said in a window still open, has to be a change until we are back (the outbox keeps it).
function actors.forgetToldWalks()
    for key, obj in pairs(actors.toldWalks) do
        claimedFollow[key], actors.walkJustPut[key] = nil, nil
        if obj:isValid() then
            pcall(function() obj:sendEvent('RemoveAIPackages', 'Follow') end)
            pcall(function() obj:sendEvent('RemoveAIPackages', 'Escort') end)
        end
    end
    actors.toldWalks = {}
end
function actors.walksWaitTick(now)
    local own = deps.ownIdFn and deps.ownIdFn() or nil
    local me = own ~= nil and deps.playerObjOf and deps.playerObjOf(own) or nil
    for key, w in pairs(actors.walksWaiting) do
        local p = puppetActors[key]
        if me and p and p.obj and p.obj:isValid() then
            actors.walksWaiting[key] = nil
            if not claimedFollow[key] then
                claimedFollow[key], actors.toldWalks[key] = true, p.obj
                actors.walkJustPut[key] = now + 10
                aimAt(p.obj, me, w.escort)
            end
        elseif now > w.till then actors.walksWaiting[key] = nil end
    end
end
-- Finding 862 (peer): a running fight (or a guard's chase) said before the player's body is here. Asked
-- again once a second for a minute; a newer word about the actor's fight replaces it.
actors.fightsWaiting, actors.FIGHT_WAIT_S = {}, 60
function actors.fightsWaitTick(now)
    if now < (actors.fightsWaitAt or 0) then return end
    actors.fightsWaitAt = now + 1
    for key, w in pairs(actors.fightsWaiting) do
        local foe = deps.playerObjOf and deps.playerObjOf(w.data.combat) or nil
        if now > w.till or foe then
            actors.fightsWaiting[key] = nil
            if now <= w.till then actors.handlers.MP_ActorAI(w.data) end
        end
    end
end
-- (Peer) A fight or a chase over a crime. crime-law F4: a witness's fight over a client-judged theft carries
-- no crime id here, so the engine's calm-down on a paid fine never ran. Remembered per thief;
-- MP_CrimeCleared (quests.lua) ends exactly this fight (calmCrimeWitnesses). OT3-1063 (015): a guard
-- chasing to arrest is alarmed about that player (alp).
function actors.noteCrimeFoe(obj, data)
    if data.crime ~= true or data.seen == false or not mp.isSystem() then return end
    local lists = data.pursue == true and actors.crimePursuers or actors.crimeWitnesses
    lists[data.combat] = lists[data.combat] or {}
    lists[data.combat][refKeyOf(obj)] = data.pursue == true or obj
    actors.mindGen = actors.mindGen + 1
    -- Finding 1866: filed in the engine too: their paid fine ends the fight for their companions and summons as well. The
    -- guard's walk to an arrest also: it is a fight when they resist, and that one says nothing of a crime. Finding 1868:
    -- as a crime seen (killing them is murder) only when the page said so. An older page, and a fight told again after a
    -- restart, do not say why it began: the fine ends it, no more.
    local body = mp.noteCrimeFight and deps.playerObjOf and deps.playerObjOf(data.combat) or nil
    if body then pcall(mp.noteCrimeFight, obj, body, data.seen == true) end
end
-- Finding 708. An event of its own: an older page took it, as an ActorAI, for "follows nobody" and lost its companion.
actors.handlers.MP_ActorWalk = function(data) actors.noteWalk(data, core.getRealTime()) end

actors.handlers.MP_ActorAI = function(data)
    if data.late ~= nil then -- finding 1442: the order it is about comes next
        if mp.isSystem() and data.ref ~= nil then
            actors.lateFollows[refKeyOf(data.ref)] = { id = data.late, till = core.getRealTime() + actors.LATE_FOLLOW_S }
        end
        return
    end
    if mp.isSystem() and data.crime == true and data.seen ~= false and type(data.combat) == 'number' then
        -- Finding 1868: a word about a crime can wait here for the actor or for the player's body (862), up to a minute. If the
        -- fine was paid meanwhile it is over: begun now, no payment would ever end that fight.
        local paid = actors.finesPaid[data.combat] or 0
        if data.paidBefore == nil then data.paidBefore = paid elseif data.paidBefore ~= paid then return end
    end
    if mp.isSystem() and data.vphase ~= nil and type(data.travel) == 'table' and actors.holdWalk and actors.holdWalk(data) then return end -- finding 1474
    local obj = actorOf(data)
    if mp.isSystem() and not (obj and actors.scriptsUp(obj)) and data.position == nil and data.done ~= true then
        -- Finding 862: not here yet; its last word of each kind is acted on when it is.
        local what = type(data.travel) == 'table' and 'travel' or data.combat ~= nil and 'combat'
            or data.hold ~= nil and 'hold' or 'follow'
        if actors.awaitActor(data.cellKey, data, what, data) then return end
    end
    if not obj then
        if mp.isSystem() and data.vphase ~= nil and data.travel ~= nil then print('[mp] walk dropped: no copy ' .. tostring(data.vphase) .. ' here') end
        return
    end
    if type(data.position) == 'table' and type(data.position.x) == 'number' then
        -- A scripted teleport from a non-holder (notePosition); the server sends it to the
        -- holder only. An empty cell name is the default exterior, resolved from x,y.
        local p = data.position
        local opts = type(p.rotZ) == 'number' and { rotation = util.transform.rotateZ(p.rotZ) } or nil
        actors.noteNpcMove(obj, 'scripted', p, tostring(p.cell or '')) -- OT3-903
        actors.sentByScript[obj.id] = true -- finding 1796: that is where its script wants it, also in the middle of a fight
        retry.teleport(obj, tostring(p.cell or ''), util.vector3(p.x, p.y or 0, p.z or 0), nil, opts)
        return
    end
    if data.done == true then
        actors.markAiDone(data, obj)
        return
    end
    if data.hold ~= nil then
        -- #77: someone is talking to this NPC. The server sends it to the holder only; a
        -- puppet's AI is off anyway. companion.lua parks it and lets it go.
        -- OT3-566: a park is asked for by a talker who named the NPC's cell. Only an NPC that is
        -- in that cell, with the talker's body in the same cell and within DIALOGUE_HOLD_REACH,
        -- is parked: a forged lock on a far NPC froze it for everyone. Letting go always passes.
        local talker = data.hold == true and data.by ~= nil and deps.playerObjOf and deps.playerObjOf(data.by) or nil
        -- Finding 866: `again`, the server repeating to a new engine a hold it took before: judged then, and the
        -- actor may be on its way to where it stood this very frame, so it is not measured, nor turned (a move).
        if data.hold == true and data.again ~= true and (not shared.inClaimedCell(obj, data.cellKey)
            or shared.bodyWithin(talker, obj, actors.DIALOGUE_HOLD_REACH) == false) then
            print('[mp] dialogue hold refused: ' .. tostring(obj.recordId) .. ' is not in reach of player ' .. tostring(data.by))
            return
        end
        if not puppetActors[refKeyOf(obj)] then
            -- FACE THE ONE TALKING. In single player the engine turns an NPC to the player on its
            -- greeting (actors.cpp updateGreetingState); here its "player" is the peer's dummy,
            -- so it kept its back to whoever spoke to it. Turned once, in place, toward their body.
            -- Finding 1303: not toward one who sneaks: that is a hand in the pocket, not a talk (Npc::activate).
            local body = data.hold == true and data.again ~= true and data.by ~= nil and deps.playerObjOf and deps.playerObjOf(data.by) or nil
            if body and body:isValid() and not (deps.sneakingFn and deps.sneakingFn(data.by)) then
                local okT, cellArg, pos, yaw = pcall(function()
                    local d = body.position - obj.position
                    local len = math.sqrt(d.x * d.x + d.y * d.y)
                    if len < 1 then return nil end
                    -- yaw from +Y toward +X; acos, not atan2: the peer is LuaJIT, the browser 5.4
                    local yaw = math.acos(math.max(-1, math.min(1, d.y / len))) * (d.x < 0 and -1 or 1)
                    return obj.cell and not obj.cell.isExterior and obj.cell.name or '', obj.position, yaw
                end)
                if okT and cellArg then
                    -- Finding 2901: a turn and no more. Set down "on the ground" (onGround), whoever stood on an edge or
                    -- over a gap between two planks went to the bottom below it: the engine takes what lies under
                    -- the middle of the body, not what carries it.
                    actors.noteNpcMove(obj, 'face-turn', nil) -- OT3-903: where it lands is read after
                    retry.teleport(obj, cellArg, pos, nil, { rotation = util.transform.rotateZ(yaw) })
                    actors.watchLanding(obj, 'the dialogue face-turn', pos)
                end
            end
            pcall(function() obj:sendEvent('MP_DialogueHold', { on = data.hold == true }) end)
        end
        return
    end
    if type(data.travel) == 'table' and type(data.travel.x) == 'number' then
        -- A scripted destination. On a puppet (AI off) it is state only; on the holder the
        -- actor walks there, which is the point.
        appliedTravel[refKeyOf(obj)] = travelKeyOf(data.travel.x, data.travel.y, data.travel.z)
        if actors.turned[obj.id] then actors.turned[obj.id] = nil end -- OT3-3569: sent elsewhere, so no walk to go back to
        if mp.isSystem() then actors.setCreeping(obj, data.travel.sneak == true) end
        pcall(function()
            obj:sendEvent('StartAIPackage', { type = 'Travel',
                destPosition = util.vector3(data.travel.x, data.travel.y or 0, data.travel.z or 0) })
        end)
        return
    end
    if data.combat ~= nil then
        -- The holder says this actor is (or stopped) fighting a player. Stacked on the puppet
        -- with its AI off it never executes; it only makes the state readable. On MP_Detach
        -- the AI resumes with the fight it was actually in, which is right.
        local foe = data.combat and deps.playerObjOf and deps.playerObjOf(data.combat) or nil
        if mp.isSystem() then
            local key = refKeyOf(obj)
            actors.fightsWaiting[key] = nil
            if type(data.combat) == 'number' and not foe then -- finding 862
                data.again = true -- it may have seen the player by then: one fight
                actors.fightsWaiting[key] = { data = data, till = core.getRealTime() + actors.FIGHT_WAIT_S }
                return
            end
        end
        if not mp.isSystem() then
            local own = deps.ownIdFn and deps.ownIdFn() or nil
            local also = false -- finding 1435: it strikes at somebody else now, and fights us too
            for _, id in ipairs(type(data.also) == 'table' and data.also or {}) do also = also or (own ~= nil and id == own) end
            fightsSaidOfUs[refKeyOf(obj)] = own ~= nil and (also or data.combat == own and data.pursue ~= true) or nil
            local us = also and data.combat ~= own and deps.playerObjOf and deps.playerObjOf(own) or nil
            if us then pcall(function() obj:sendEvent('MP_ScriptOrderSelf', { kind = 'fightagain', target = us }) end) end
        end
        if not foe and (data.foeRef ~= nil or data.foeNet ~= nil) then
            -- #351: the holder's actor is fighting another actor; mirror it so the state is readable.
            local foeObj = actorOf({ ref = data.foeRef, net = data.foeNet })
            if foeObj and foeObj ~= obj then
                if data.again == true then -- finding 536
                    pcall(function() obj:sendEvent('MP_ScriptOrderSelf', { kind = 'fightagain', target = foeObj }) end)
                    return
                end
                pcall(function() obj:sendEvent('StartAIPackage', { type = 'Combat', target = foeObj }) end)
                return
            end
        end
        if foe and data.turns == true and data.vphase ~= nil and mp.isSystem() then actors.turnOn(obj, foe, data.combat) end
        -- Finding 536: said again for a newcomer. The actor's own script knows whether this fight
        -- is on it already; no second package and no second shout for those who saw it start.
        if data.again == true then
            if foe and not (data.pursue == true and not mp.isSystem()) then -- a chase is the holder's alone (561)
                actors.noteCrimeFoe(obj, data) -- finding 863: a new engine is told a crime's fight like this
                pcall(function() obj:sendEvent('MP_ScriptOrderSelf', { kind = data.pursue == true and 'chaseagain' or 'fightagain', target = foe }) end)
            end
            return
        end
        if foe then
            -- `pursue`: a guard's arrest chase for a small crime, not a fight.
            local pursue = data.pursue == true
            -- OT3-1063 finding 561: only the engine that RUNS the guard chases. A viewer's copy never
            -- executes a package, so a chase put on it never ended, and Npc::activate reads any
            -- Pursue as "chasing the player here": the guard after a thief answered every bystander
            -- "in combat" and could not be talked to for the rest of the visit.
            if pursue and not mp.isSystem() and not held[data.cellKey or ''] then return end
            pcall(function() obj:sendEvent('StartAIPackage', { type = pursue and 'Pursue' or 'Combat', target = foe }) end)
            actors.noteCrimeFoe(obj, data)
            -- The provoking shout (#227): rolled here, once at the fight's start, UNLESS the
            -- holder is known to relay its own AI's lines (OT3-278 actors.noteVoice): then every
            -- viewer plays the same relayed line instead. Known = a relayed combat voice reached
            -- this client this session; and never within VOICE_HOLD_S of a relayed line for this
            -- NPC (no double voice). A peer that relays nothing leaves today's roll in place.
            if not pursue and puppetActors[refKeyOf(obj)] and actors.mayRollVoice(obj, core.getRealTime()) then
                pcall(function()
                    if math.random(0, 99) < (tonumber(core.getGMST('iVoiceAttackOdds')) or 0) then mp.say(obj, 'attack') end
                end)
            end
        else
            pcall(function() obj:sendEvent('RemoveAIPackages', 'Combat') end)
        end
        return
    end
    local key = refKeyOf(obj)
    if actors.turned[obj.id] then actors.turned[obj.id] = nil end -- OT3-3569: the newer word on whom he follows
    for _, list in pairs(followersOf) do list[key] = nil end
    if data.follow ~= nil then
        followersOf[data.follow] = followersOf[data.follow] or {}
        followersOf[data.follow][key] = { obj = obj, escort = data.escort }
    end
    local target = deps.playerObjOf and deps.playerObjOf(data.follow) or nil
    if mp.isSystem() then
        print(string.format('[mp] follow claim: %s -> player %s target=%s holder=%s', tostring(obj.recordId),
            tostring(data.follow), target and 'yes' or 'NO', tostring(actors.isHolderOf(actors.cellKeyOfObj(obj)))))
    end
    if target then
        aimAt(obj, target, data.escort)
    else
        -- Only Follow is removed, never the whole stack: clearing everything would also cancel
        -- the combat and wander packages that make the actor an actor.
        pcall(function() obj:sendEvent('RemoveAIPackages', 'Follow') end)
        pcall(function() obj:sendEvent('RemoveAIPackages', 'Escort') end)
    end
end

-- Finding 2102: GEAR OUT OF A RANDOM LIST IS ROLLED BY EVERY ENGINE FOR ITSELF. The holder names what its body wears; a copy that
-- rolled something else does not own it, waited 30 s with the whole outfit (equipWhenReady) and then kept its own: a guard
-- with an axe on one screen, a mace on the next, and a sword where the fight is. The copy is given what it lacks. (Pages only: a
-- private copy on the simulator has its original's pack already, less what a quest took: variants.lua copyInventory.) At its first
-- outfit it gives up its own piece of that slot for it, so that nobody can steal what the real one never had.
actors.dressed = {} -- refKey -> { record id -> when it was given }
function actors.giveWorn(obj, slots)
    local objects = require('scripts.mp.objects')
    if objects.packWatched and objects.packWatched(obj) then return end
    local okD, dead = pcall(types.Actor.isDead, obj)
    if okD and dead then return end -- a body's pack is loot: the server's list decides
    local key, now = refKeyOf(obj), core.getRealTime()
    local given, first = actors.dressed[key], false
    if not given then given, first = {}, true; actors.dressed[key] = given end
    local inv, worn, named = types.Actor.inventory(obj), types.Actor.getEquipment(obj), {}
    for _, id in pairs(slots) do named[id] = true end
    for slot, id in pairs(slots) do
        if type(id) == 'string' and not inv:find(id) and now - (given[id] or -10) > 2
            and not shared.isBoundRecord(core, id) then -- a conjured piece comes and goes with its effect
            given[id] = now
            local ok, err = pcall(function() world.createObject(id, 1):moveInto(inv) end)
            local own = worn[tonumber(slot) or slot]
            if not ok then print('[mp] ' .. guard.rid(obj) .. ' cannot be given ' .. tostring(id) .. ': ' .. tostring(err))
            else
                if first and own and not named[own.recordId] then own:remove() end
                -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                print(string.format('[mp] gear given "%s" %s %s', guard.rid(obj), tostring(obj.id), tostring(id):gsub(' ', '_'))) -- s2228
                -- @testhook end
            end
        end
    end
end

-- Finding 2293: WHAT A QUEST GAVE THEM TO WEAR STAYS ON. The gift is this character's own (objects.gifts); the body everybody shares
-- on the simulator does not have it, and the outfit it names put the old clothes back on. What the engine here put on of the gifts
-- keeps its place in that outfit; whether a gift is worn at all is the engine's own choice, as in the original. Not the left hand:
-- a torch or a shield follows the simulator.
actors.outfits = {} -- refKey -> { slot -> record id }: what the simulator named last
actors.giftsDue = {} -- refKey -> { obj, n }: the engine was asked to dress them, seen a frame or two later
function actors.keepGifts(obj, slots)
    local gifts = (require('scripts.mp.objects').gifts or {})[obj.id]
    if not gifts or next(gifts) == nil then return slots end
    local all = {}
    for slot, id in pairs(slots) do all[tonumber(slot) or slot] = id end
    for slot, item in pairs(types.Actor.getEquipment(obj)) do
        if slot ~= types.Actor.EQUIPMENT_SLOT.CarriedLeft and gifts[string.lower(item.recordId)] then all[slot] = item.recordId end
    end
    return all
end

function actors.wear(obj, slots)
    local _, kept = guard.entry('actors.keepGifts', actors.keepGifts, obj, slots)
    slots = kept or slots
    guard.step('actors.giveWorn', actors.giveWorn, obj, slots) -- finding 2102
    pcall(function() obj:sendEvent('MP_Equip', { slots = slots }) end)
end

-- After a login the page lays the gift into their pack itself (objects.layInvDelta), and the engine dresses nobody for that.
function actors.dressInGifts(obj)
    if mp.isSystem() or not mp.dressActor then return end
    mp.dressActor(obj)
    actors.giftsDue[refKeyOf(obj)] = { obj = obj, n = 3 }
end

function actors.giftsTick()
    for key, due in pairs(actors.giftsDue) do
        due.n = due.n - 1
        if due.n <= 0 then
            actors.giftsDue[key] = nil
            -- The engine chose the whole outfit anew: all but the gifts goes back to what the simulator named.
            if actors.outfits[key] and puppetActors[key] and due.obj:isValid() then actors.wear(due.obj, actors.outfits[key]) end
        end
    end
end

actors.handlers.MP_ActorEquip = function(data)
    local obj = actorOf(data)
    -- Finding 1146: before the puppet's own script is up as well. Absent: it serves nobody (any more).
    if obj and not mp.isSystem() and mp.setServedPlayer then
        pcall(mp.setServedPlayer, obj, type(data.serves) == 'number' and data.serves or 0, data.byCommand == true)
        guard.step('actors.noteServes', actors.noteServes, obj, type(data.serves) == 'number' and data.serves > 0 and data.byCommand ~= true and data.serves or nil)
    end
    if obj and puppetActors[refKeyOf(obj)] then
        -- OT3-1652: the holder's NPC is (or is no longer) a werewolf. Applied only on a change (the
        -- puppet's own copy of the script may have turned it already; setWerewolf re-equips on
        -- every call), before the slots, which then name the holder's werewolf robe.
        if type(data.ww) == 'boolean' then
            pcall(function()
                local was = types.NPC.isWerewolf(obj)
                if was ~= data.ww then types.NPC.setWerewolf(obj, data.ww) end
                print(string.format('[mp] actor %s werewolf form from its holder: %s (here: %s)', tostring(obj.recordId), tostring(data.ww), tostring(was))) -- s1575
            end)
        end
        local slots = {}
        for slot, id in pairs(data.slots or {}) do slots[slot] = deps.toLocal and deps.toLocal(id) or id end -- finding 905
        local plain = data.ww ~= true and not mp.isSystem()
        actors.outfits[refKeyOf(obj)] = plain and slots or nil
        if not plain then pcall(function() obj:sendEvent('MP_Equip', { slots = slots }) end)
        elseif not actors.giftsDue[refKeyOf(obj)] then actors.wear(obj, slots) end
    end
end

-- Phase 3 public economy: this corpse must carry nothing. Sent by the server for unique
-- NPCs in a world that respawns them — killing a god stays a spectacle, it just is not a
-- payday, and without this an infinite-respawn world mints artifacts forever. Applied by
-- every client in the cell (an event, not a per-player view), so nobody can decline it.
actors.handlers.MP_ActorStripLoot = function(data)
    local obj = actorOf(data)
    if not obj then return end
    -- OT3-278: the quest items the server names stay on the body (a no-drop unique still
    -- carries the note or key a quest needs from it).
    local keep = {}
    for _, id in ipairs(type(data.keep) == 'table' and data.keep or {}) do
        if type(id) == 'string' then keep[string.lower(id)] = true end
    end
    pcall(function()
        for _, item in ipairs(types.Actor.inventory(obj):getAll()) do
            if item:isValid() and not keep[string.lower(item.recordId)] then item:remove() end
        end
    end)
end

actors.handlers.MP_ActorDeath = function(data)
    local obj = actorOf(data)
    -- OT3-616: shown live: this engine is a witness (a mute left by an older record is lifted).
    -- OT3-672: unless the server marks it `mute` ([sharing] killEffectCheck = "enforce", this
    -- character is a bystander of that death, killeffects.deathOwners): then OnDeath reads 0 here,
    -- so the dead actor's script never writes its journal entry, item, topic or message on a
    -- bystander's engine. The mute goes on BEFORE the puppet is killed below (the peer sends the
    -- death edge before the bars that would kill it too).
    if obj then
        actors.fellAgain(refKeyOf(obj))
        killedAt[refKeyOf(obj)] = core.getRealTime() -- OT3-781: a bar report from before it is stale
        netDeadAt[refKeyOf(obj)] = killedAt[refKeyOf(obj)] -- OT3-839
        if data.mute == true then
            sawDie[refKeyOf(obj)] = nil
            if mp.muteOnDeath then pcall(mp.muteOnDeath, obj, true) end
            actors.deathCounted(obj) -- not this character's
        else
            sawDie[refKeyOf(obj)] = true
            if mp.muteOnDeath then pcall(mp.muteOnDeath, obj, false) end
        end
    end
    if obj and not mp.isSystem() and type(data.fall) == 'number' and mp.setDeathFall then pcall(mp.setDeathFall, obj, data.fall) end -- finding 1975
    if obj and not mp.isSystem() then guard.step('actors.noteServes', actors.noteServes, obj, nil) end -- OT3-3714: the dead are seen, where they fell
    if obj and puppetActors[refKeyOf(obj)] then
        pcall(function() obj:sendEvent('MP_Kill', { hit = data.hit, arm = data.arm }) end) -- finding 2905: the blow, when the death names it
    elseif obj and not mp.isSystem() then
        -- OT3-1163: A DEATH FOR A COPY NOT PUPPETED THIS MOMENT IS KEPT. A body between an
        -- ActorCellChange (which detaches its puppet) and its next pose, or a neighbour cell's
        -- actor that has had no pose yet, took nothing from its death and stood on, alive, while
        -- the holder streamed its corpse. It dies when it is puppeted (here or on its next pose).
        actors.keepDeath(refKeyOf(obj), obj, data.cellKey)
    end
    -- The one we were talking to (quests.lua closes the window, backlog 228).
    if obj and deps.actorDeathFn then pcall(deps.actorDeathFn, obj) end
end

-- OT3-292: this character is credited with that death (server: quests.ts sendOnDeath). Its
-- client-class script may read OnDeath once; other clients' copies never do (OpOnDeath).
actors.handlers.MP_ActorOnDeath = function(data)
    if mp.isSystem() or not mp.grantOnDeath then return end
    local obj = actorOf(data)
    if obj then pcall(mp.grantOnDeath, obj) end
    -- Finding 066 (s1344): a credited death is this character's fight, whoever landed the blows.
    if obj and actors.ownDeathGranted then pcall(actors.ownDeathGranted, obj) end
    if obj and mp.onDeathState then pcall(mp.onDeathState, obj, 'at grant') end -- s214
    -- One line per grant (s214): whether it named a body here at all.
    print(string.format('[mp] OnDeath granted: %s id=%s', obj and tostring(obj.recordId) or 'no such actor here', obj and tostring(obj.id) or '-'))
    -- s214 (OT3-292): the grant landed but the journal never moved. Its script only reads it
    -- while the body is ENABLED (a disabled ref's local script does not run) and DEAD here
    -- (OpOnDeath takes the grant once the actor is dead). Say both now and over the next
    -- seconds; the engine says "[mp] OnDeath taken" when the script consumed it.
    if obj then
        local t = core.getRealTime()
        onDeathWatch[#onDeathWatch + 1] = { obj = obj, recordId = tostring(obj.recordId), at = t, marks = { 0, 1, 3, 8 }, next = 1 }
    end
end

-- OT3-451: this character fought that actor when it was knocked out (server: quests.ts
-- peerKnockout). Its client-class script may read OnKnockout once; a watcher's never does.
actors.handlers.MP_ActorOnKnockout = function(data)
    if mp.isSystem() or not mp.grantOnKnockout then return end
    local obj = actorOf(data)
    if obj then pcall(mp.grantOnKnockout, obj) end
    print(string.format('[mp] OnKnockout granted: %s', obj and tostring(obj.recordId) or 'no such actor here'))
end

-- OT3-715: whether this character fought that actor (server: quests.ts noteFought). A client
-- that did not blocks the actor's scripted ForceGreeting (mwscript OpForceGreeting): its copy of
-- a yield script (dandrasScript, karrodScript) saw someone else beat the actor, and the greeting
-- would run that beat's results -- a journal stage -- on this character. A fighter unblocks.
-- A content actor not loaded yet is blocked by its id (the cell state comes before the cell).
-- OT3-831 (s726 on 6700e570): THE HELD SCRIPT'S DEATH IS NOT THIS CHARACTER'S. While blocked, the
-- actor's local script does not run here (OT3-718), so the died flag its death set on this
-- engine is never read. The fight ends when the server forgets the death (quests.ts fightOver,
-- {mine:true} to every viewer, just before the revive): the script ran again on the still-dead
-- body and read OnDeath == 1 for a kill this character only watched. B, beside A's kill of
-- Karstaag, wrote BM_WildHunt 82 at his 2 h reset, Hircine's scene started (DisablePlayerControls)
-- and the revived giant beat B to death. A block lifted on a dead actor now mutes OnDeath on it
-- (the muted read drops the flag); a live death after this is a new one (MP_ActorDeath).
local greetHeld = {} -- refKey -> { obj }: blocked here ({mine:false}) and not lifted since; `old`: told by a session that is over
-- OT3-1063 finding 066 (s1344 on the release 8 images): THE CREDITED DEATH'S SCRIPT IS NOT A
-- BYSTANDER'S. B, in A's party, landed every blow on A's Hircine aspect, so the server told A
-- {mine:false} (only blow landers own the fight) and A's engine held the aspect's local script
-- (OT3-718). The death was A's (quests.ts sendOnDeath: the fighters and the party sharing the
-- kill), the grant was stored, and the held aspect1Script never read it: BM_WildHunt stayed at 87.
-- The grant lifts the hold (never muting the OnDeath it brings), and a later {mine:false} for the
-- same actor does not hold it again until the fight is over ({mine:true}, its reset).
actors.deathOwned = {} -- refKey -> true (a field, not a local: this chunk is near the local limit)
function actors.ownDeathGranted(obj)
    local okK, key = pcall(refKeyOf, obj)
    if not (okK and key) then return end
    actors.deathOwned[key] = true
    greetHeld[key] = nil
    if mp.blockForcedGreeting then pcall(mp.blockForcedGreeting, obj, false) end
end
actors.handlers.MP_ForcedGreeting = function(data)
    if mp.isSystem() or not mp.blockForcedGreeting then return end
    local obj = actorOf(data)
    if not obj and data.vphase == nil and data.net == nil and data.ref ~= nil then obj = data.ref end
    if not obj then return end
    local okK, key = pcall(refKeyOf, obj)
    if not okK then key = nil end
    if data.mine ~= true and key and actors.deathOwned[key] then return end -- finding 066
    if data.mine == true and key then actors.deathOwned[key] = nil end
    if data.mine ~= true then
        if key then greetHeld[key] = { obj = obj } end
    elseif key and greetHeld[key] then
        greetHeld[key] = nil
        local okD, dead = pcall(types.Actor.isDead, obj)
        if okD and dead and mp.muteOnDeath then pcall(mp.muteOnDeath, obj, true) end
    end
    pcall(mp.blockForcedGreeting, obj, data.mine ~= true)
end
-- Finding 2003: "it is yours again" is said once. Into a dead line, or by a server that was started again and knows of no fight, it was
-- never heard: the block has no end of its own, and that NPC never greeted this player again. The server says at each
-- cell whose fights go on; what it has not said again GREET_OLD_S after the first cell state of the new session is over.
-- A tick counts a second at most (net.lua, LIVENESS_STEP_MAX): a slow join, a frozen page and a laptop that slept are not
-- time in which the server was heard. If no cell state ever comes, GREET_NEVER_S after the join ends it.
actors.GREET_OLD_S, actors.GREET_NEVER_S = 15, 120
actors.greetOld = nil -- { at = last tick, joined = seconds in the session, heard = seconds since its first cell state (nil: none yet) }
function actors.greetingsOld()
    for _, h in pairs(greetHeld) do h.old = true actors.greetOld = {} end
end
function actors.greetingsTick(now)
    local g = actors.greetOld
    if not deps.ownIdFn() then g.at, g.joined, g.heard = nil, nil, nil return end -- not joined yet
    local step = math.max(0, math.min(1, now - (g.at or now)))
    g.at, g.joined, g.heard = now, (g.joined or 0) + step, g.heard and g.heard + step
    if (g.heard or 0) < actors.GREET_OLD_S and g.joined < actors.GREET_NEVER_S then return end
    actors.greetOld = nil
    local over = {}
    for _, h in pairs(greetHeld) do if h.old then over[#over + 1] = h.obj end end
    for _, obj in ipairs(over) do actors.handlers.MP_ForcedGreeting({ ref = obj, mine = true }) end
end

-- OT3-451: this character murdered that actor (server: quests.ts peerMurder). The murder
-- happened on the peer, so only this grant lets the victim's script read OnMurder here; a
-- bystander's client never gets one (OpOnMurder).
actors.handlers.MP_ActorOnMurder = function(data)
    if mp.isSystem() or not mp.grantOnMurder then return end
    local obj = actorOf(data)
    if obj then pcall(mp.grantOnMurder, obj) end
    print(string.format('[mp] OnMurder granted: %s', obj and tostring(obj.recordId) or 'no such actor here'))
end

-- s214: what the Lua API knows of the body's MWScript: present, in LocalScripts (isRunning),
-- and its locals. 'none' = no local script instance; 'error:<msg>' = the API threw.
function actors.mwscriptState(o)
    local ok, res = pcall(function()
        local sc = world.mwscript.getLocalScript(o)
        if not sc then return 'none' end
        local vars = {}
        pcall(function()
            for k, v in pairs(sc.variables) do vars[#vars + 1] = tostring(k) .. '=' .. tostring(v) end
        end)
        table.sort(vars)
        return string.format('{id=%s running=%s vars={%s}}', tostring(sc.recordId), tostring(sc.isRunning),
            table.concat(vars, ','))
    end)
    return ok and res or ('error:' .. tostring(res))
end

-- One line per mark: is the granted body still one whose script can read OnDeath?
local function onDeathWatchTick(now)
    for i = #onDeathWatch, 1, -1 do
        local w = onDeathWatch[i]
        local m = w.marks[w.next]
        if m and now - w.at >= m then
            local o = w.obj
            local okV, isValid = pcall(function() return o:isValid() end)
            local okE, enabled = pcall(function() return o.enabled end)
            local okD, dead = pcall(types.Actor.isDead, o)
            local okH, hp = pcall(function() return types.Actor.stats.dynamic.health(o).current end)
            local okS, script = pcall(function() return o.type.record(o).mwscript end)
            local okC, cell = pcall(function() return cellKeyOf(o.cell) end)
            -- OT3-278: the body may have left the scene (Object is not available): never let a
            -- stale watch throw here, or w.next never advances and it throws every frame.
            local okR, rid = pcall(function() return o.recordId end)
            local okP, isPuppet = pcall(function() return puppetActors[refKeyOf(o)] ~= nil end)
            print(string.format('[mp] OnDeath watch +%ds %s: valid=%s enabled=%s dead=%s hp=%s script=%s cell=%s puppet=%s mwscript=%s',
                m, tostring(okR and rid or w.recordId or '?'), tostring(okV and isValid), tostring(okE and enabled), tostring(okD and dead),
                tostring(okH and hp), tostring(okS and script), tostring(okC and cell),
                tostring(okP and isPuppet), actors.mwscriptState(o)))
            -- The engine's side of the same body (mwmp/luabindings.cpp onDeathState).
            if mp.onDeathState then pcall(mp.onDeathState, o, '+' .. m .. 's') end
            w.next = w.next + 1
        end
        if not w.marks[w.next] then table.remove(onDeathWatch, i) end
    end
end

-- The inverse of ActorDeath (#293): the holder's copy came back to life (scripted
-- Resurrect). mp.resurrect(obj) is the engine's own revive; the puppet drops its dead latch.
-- `byScript` (finding 630): a script's own Resurrect is the next step of that script, not a new
-- actor. BM_spriggan (Solstheim's forest) dies three times, counted in her script's `deathvar`,
-- which runs on each client: zeroed at every rise she never reached 3 and could not be killed
-- for good, by anyone.
-- OT3-1063 finding 529: WHO THE WORLD BRINGS BACK STANDS AT ITS OWN PLACE, as the engine's own respawn
-- has it (Npc::respawn, "Reset to original position"). It stood up where it had been killed: a cave's
-- bandits at the entrance they were drawn to, a guard down the road, one on the bed of a harbour, and
-- Tarhiel at the foot of his fall. Not one a quest had taken elsewhere, nor a body without a place.
local HOME_NEAR, HOME_FAR = 64, 8192
function actors.riseAtHome(obj, key)
    if actors.phaseMoved[key] then return end
    local ok, cell, home, at, to, rot = pcall(function()
        if not obj.contentFile then return nil end
        return obj.cell, obj.startingCell, obj.position, obj.startingPosition, obj.startingRotation
    end)
    if not (ok and cell and home and at and to) then return end
    if cell ~= home and not (cell.isExterior and home.isExterior) then return end
    local dx, dy, dz = at.x - to.x, at.y - to.y, at.z - to.z
    local far = dx * dx + dy * dy
    if far + dz * dz <= HOME_NEAR * HOME_NEAR or (cell ~= home and far > HOME_FAR * HOME_FAR) then return end
    actors.noteNpcMove(obj, 'back home', to, cell.isExterior and '' or cell.name)
    retry.teleport(obj, cell.isExterior and '' or cell.name, to, nil, { rotation = rot })
    if mp.setWanderHome then pcall(mp.setWanderHome, obj, to.x, to.y, to.z) end
    print(string.format('[mp] %s (%s) comes back at its own place (%.0f,%.0f,%.0f), not where it fell (%.0f,%.0f,%.0f)',
        tostring(obj.recordId), key, to.x, to.y, to.z, at.x, at.y, at.z))
end
function actors.reviveLocal(obj, byScript)
    local key = refKeyOf(obj)
    -- OT3-1464: a resurrect at base health 0 stands the body up alive at 0 HP (CreatureStats::
    -- resurrect sets current = base): a born corpse (or a SetHealth 0 kill) stays the corpse.
    if actors.bornCorpse(obj) then
        print('[mp] revive refused (health base 0, a corpse by its record): ' .. tostring(obj.recordId))
        return false
    end
    if puppetActors[key] then
        -- OT3-833 (s716 on 6700e570): A PUPPET'S CLIENT-RUN SCRIPT STANDS UP FRESH TOO. Its AI is
        -- the holder's, but a client-class local script (barilzarScript) runs on this engine
        -- alone, so its locals live here and OT3-826's reset on the holder never reaches them.
        -- A puppet only dies here by the network's word (ActorDeath, the record), so standing it
        -- up undoes that death. Kept, a once-only latch spent while it could not act stayed spent:
        -- B's greetOnce went to -1 while Barilzar lay dead on B's engine (startDialogue refuses a
        -- dead speaker, but the script still sets the latch), and after the reset he fought B and
        -- never greeted. Only the locals are reset, and only on a body dead when the action runs.
        -- OT3-3612: `script`: a death that script has not read yet (a menu is open) stays to be read.
        if byScript then pcall(mp.resurrect, obj, { script = true }) else pcall(mp.resurrect, obj, { locals = true }) end
    else
        -- OT3-826 (s718 on 780a3d98): the holder's own actor is only ever stood up here when the
        -- server forgot its death (flushRevives: a respawn, a reset unique, a phase copy's death),
        -- so it comes back as the content copy: the record's Fight/Hello/Alarm/Flee and its
        -- script's locals at 0 (luabindings.cpp resetToRecord). Without it the peer's one
        -- Almalexia stood up for B's phase with Fight 100 and Sotha_Alma at -1 from A's fight.
        pcall(mp.resurrect, obj, { fresh = true })
        if deps.freshRiseFn then deps.freshRiseFn(obj) end -- finding 3851
        if not byScript then actors.risen[key] = true end -- finding 529: moved once it lives
    end
    sawDie[key] = nil -- OT3-616: alive again: its next death is a new one
    recordedDead[key] = nil
    netDeadAt[key] = nil -- OT3-839
    pendingDeaths[key] = nil
    if mp.muteOnDeath then pcall(mp.muteOnDeath, obj, false) end
    if puppetActors[key] then pcall(function() obj:sendEvent('MP_Revive', {}) end)
    else
        -- OT3-828 (s716 on 780a3d98): A REVIVED ACTOR STANDS UP FRESH. The engine's resurrect
        -- keeps the AI stack, so the holder's Barilzar, stood up when his storied death was
        -- forgotten, still held the Combat package of A's old fight. He swung 0.2 s after the
        -- revive and fought B (a stale target on the peer dummy goes to the nearest avatar,
        -- companion.lua) before B's own forced greeting could open. His fight ended with his death.
        pcall(function() obj:sendEvent('RemoveAIPackages', 'Combat') end)
    end
end
-- OT3-839: THE HOLDER ANSWERS A REVIVE IT APPLIED. Its revive edge (broadcastCell) is what tells
-- the server the revive is done and relays it to the viewers, and it fires on a tracked death. A
-- revive applied on the grant's own tick (s595: B's entry granted the cave and asked for Melar
-- Baram in the same breath) stood up a corpse not tracked yet, so no edge went out: the server
-- re-asked on every entry and no viewer was ever sent the ActorRevive.
-- OT3-1063 (finding 446): the row carries its body. Without it broadcastCell read the row as an
-- actor that is gone and dropped it on the next frame, before a room just granted had its actors:
-- no edge went out, the server asked again at every entry, and each ask ended the standing NPC's
-- fight. A living one is answered too (nothing to stand up). True = it was dead here.
local function trackReviveEdge(data, obj)
    local cell = type(data) == 'table' and type(data.cellKey) == 'string' and held[data.cellKey] or nil
    if not cell or puppetActors[refKeyOf(obj)] then return true end
    local okd, dead = pcall(types.Actor.isDead, obj)
    local key = refKeyOf(obj)
    cell.actors[key] = cell.actors[key] or { deathNo = 0 }
    cell.actors[key].obj = cell.actors[key].obj or obj
    cell.actors[key].dead = true
    return not okd or dead == true
end
-- OT3-1063 (finding 445): the cell state named a runtime actor this engine already has: its name
-- outlives the hold. Tracked from here, so one that went while the cell was let go (its list rolled
-- again, a summon that ran out) or stands in another cell is said by broadcastCell's left-cell loop.
function actors.trackNamed(obj, netId, cellKey)
    local cell = held[cellKey]
    if not cell or puppetActors[refKeyOf(obj)] then return end
    local key = refKeyOf(obj)
    if not cell.actors[key] then cell.actors[key] = { deathNo = 0, obj = obj, netId = netId } end
end
actors._trackReviveEdge = trackReviveEdge -- test handle
actors.handlers.MP_ActorRevive = function(data)
    local obj = actorOf(data)
    if not obj then
        -- OT3-781: not loaded here yet (a cell still streaming in): kept until it resolves.
        pendingRevives[#pendingRevives + 1] = { data = data, untilT = core.getRealTime() + REVIVE_RETRY_S }
        print('[mp] revive queued (not loaded here yet) in ' .. tostring(data.cellKey))
        return
    end
    if not trackReviveEdge(data, obj) then return end
    if actors.risesTooSoon(data, obj) then return end
    print('[mp] revive applied: ' .. tostring(obj.recordId))
    actors.reviveLocal(obj, data.script == true)
end
-- Finding 2598: A PAGE THAT STOOD STILL GETS THE DEATH AND THE RISE IN ONE FRAME. The script that counts her deaths runs once a frame: raised at
-- once, she had not died for it, and the count stayed one short. The script itself waits a second before it raises her, so on a page that keeps
-- up this never holds anything: a rise less than half a second or five frames behind the death waits for them.
local RISE_AFTER_S, RISE_AFTER_FRAMES = 0.5, 5
function actors.risesTooSoon(data, obj)
    local key = refKeyOf(obj)
    if data.script ~= true or mp.isSystem() or not puppetActors[key] or not netDeadAt[key] then return false end
    local now = core.getRealTime()
    if now - netDeadAt[key] >= RISE_AFTER_S then return false end
    pendingRevives[#pendingRevives + 1] = { data = data, untilT = now + REVIVE_RETRY_S, from = netDeadAt[key] + RISE_AFTER_S, frames = RISE_AFTER_FRAMES, key = key }
    print('[mp] revive waits for its script to read the death: ' .. tostring(key))
    return true
end
-- On a very slow page the five frames take longer than the guard of the bars (1.5 s): she lies until her own rise, and nothing else stands her up.
function actors.riseWaits(key)
    for _, p in ipairs(pendingRevives) do if p.key == key then return true end end
    return false
end
-- She has fallen again meanwhile: that rise is over.
function actors.fellAgain(key)
    for i = #pendingRevives, 1, -1 do if pendingRevives[i].key == key then table.remove(pendingRevives, i) end end
end
function actors.reviveRetryTick()
    local now = core.getRealTime()
    for i = #pendingRevives, 1, -1 do
        local p = pendingRevives[i]
        local obj = actorOf(p.data)
        if p.frames then p.frames = p.frames - 1 end
        if p.frames and obj and (p.frames > 0 or now < p.from) then -- not yet
        elseif obj then
            if trackReviveEdge(p.data, obj) then
                print('[mp] revive applied (queued): ' .. tostring(obj.recordId))
                actors.reviveLocal(obj, p.data.script == true)
            end
            table.remove(pendingRevives, i)
        elseif now > p.untilT then
            print('[mp] revive expired (never loaded here) in ' .. tostring(p.data.cellKey))
            table.remove(pendingRevives, i)
        end
    end
end
actors._pendingRevives = function() return #pendingRevives end -- test handle

-- OT3-664: the server forgot a levelled list spawn's death (its respawn pace, respawnpace.ts):
-- the list deletes the corpse and rolls a fresh creature now (mp.rerollLevelled), which is named
-- like any list spawn. Answered once the corpse resolved here, rolled or not; a corpse not loaded
-- here is asked again with the cell's next state send.
actors.handlers.MP_ActorReroll = function(data)
    local obj = actorOf(data)
    if not obj then return end
    local ok, did = false, false
    if mp.rerollLevelled then ok, did = pcall(mp.rerollLevelled, obj) end
    did = ok and did == true
    print(string.format('[mp] levelled reroll asked for n:%s in %s -> %s', tostring(data.net), tostring(data.cellKey),
        did and 'rolling' or 'not a dead list spawn here'))
    mp.sendEvent('ActorRerolled', { cellKey = data.cellKey, epoch = data.epoch, net = data.net, ok = did or nil })
end

-- THE KILL TALLIES (authKills, above).
--
-- A single setDeadCount on arrival is NOT enough: a non-holder ALSO increments its own
-- engine death counter when its puppet dies, and that local bump can land after the
-- server's value, leaving the record permanently one too high (observed: holder=1,
-- non-holder=2). Since the shared tally is owned by the server, converging on it
-- continuously is both correct and idempotent — the holder's own count already agrees,
-- and any death the server hasn't counted yet arrives as a fresh WorldKillCount.
-- Finding 1465: the number names the body whose death it holds, so the end of that fall adds no second one.
actors.handlers.MP_WorldKillCount = function(data)
    if data.refId and data.count then
        authKills[data.refId] = data.count
        mp.setDeadCount(data.refId, data.count)
        if data.ref ~= nil or data.net ~= nil then actors.deathCounted(actorOf(data)) end
        watchKillRecord = data.refId -- mirror this record's tally for the scenarios
    end
end
actors.handlers.MP_KillNotCounted = function(data) actors.deathCounted(actorOf(data)) end -- seen, and somebody else's

-- Test hook (holder side): damage a specific cell NPC to death so the death edge, the
-- ActorDeath relay and the shared kill tally can be asserted end to end.
-- WorldCellState names every actor recorded dead in this cell. A puppet already here dies
-- now; one puppeted later dies on registration (above). Keyed by refKey, like the relay.
-- In a cell we HOLD the body dies for real (the peer loads vanilla after a restart).
-- The wire names an actor "c:<index>:<contentFile>" or "n:<netId>" (proto/ref.ts); the
-- puppet table is keyed by the local object id (refKeyOf). Resolve first -- looked up raw,
-- the wire key matched nothing and every recorded death was a no-op.
local function objOfWireKey(key)
    local netId = key:match('^n:(%d+)$')
    if netId then return deps.objOfNet and deps.objOfNet(tonumber(netId)) end
    local index, cf = key:match('^c:(%d+):(%d+)$')
    if not index then return nil end
    local contentName = core.contentFiles.list[tonumber(cf) + 1]
    if not contentName then return nil end
    local ok, obj = pcall(function() return world.getObjectByFormId(core.getFormId(contentName, tonumber(index))) end)
    return ok and obj or nil
end
actors.objOfWireKey = objOfWireKey

-- HOLDER RETRY (s157 #187: eldafire came back alive on the restarted peer while every screen
-- showed her corpse). The record is answered ONCE per held cell and a key that does not resolve
-- in that frame was dropped ("the next WorldCellState says it again" -- never true for a holder:
-- nothing re-sends it) while `recorded` opened the bars anyway. A held cell now keeps its unkilled
-- keys and retries each tick for DEATH_RETRY_SECONDS. Bounded: a scripted Resurrect after that
-- must not be undone by a stale list.
local DEATH_RETRY_SECONDS = 30
-- OT3-1063 (finding 448): a recorded death on an actor alive here (a restarted peer loads it so):
-- its body dies for real, in its own Self context (selfkill.lua), where the snapshot had the corpse.
-- It used to die at its content spot, away from where every player had left the body.
function actors.killHeld(cell, obj)
    if obj:hasScript('scripts/mp/selfkill.lua') then return end
    local key = refKeyOf(obj)
    for i, a in ipairs(cell.deadSnap or {}) do
        local o = actorOf(a)
        if o and refKeyOf(o) == key then
            table.remove(cell.deadSnap, i)
            local cellArg = obj.cell and not obj.cell.isExterior and obj.cell.name or ''
            retry.teleport(obj, cellArg, util.vector3(a.x, a.y, a.z), nil,
                type(a.rotZ) == 'number' and { rotation = util.transform.rotateZ(a.rotZ) } or nil)
            break
        end
    end
    pcall(function() obj:addScript('scripts/mp/selfkill.lua', {}) end)
end
local function killRecorded(cell, now)
    local left = {}
    for _, wireKey in ipairs(cell.deathKeys or {}) do
        local obj = objOfWireKey(wireKey)
        local okv, valid = pcall(function() return obj and obj:isValid() end)
        if okv and valid then
            local okd, dead = pcall(types.Actor.isDead, obj) -- a key that names a non-actor must not abort the holder tick
            if okd and not dead then
                actors.killHeld(cell, obj)
                left[#left + 1] = wireKey -- until it reads dead
            end
        else
            left[#left + 1] = wireKey
        end
    end
    cell.deathKeys = (#left > 0 and now < (cell.deathUntil or 0)) and left or nil
    if #left > 0 and not cell.deathKeys then print('[mp] recorded deaths never applied in ' .. tostring(cell.cellKey) .. ': ' .. table.concat(left, ',')) end
end

-- OT3-781 (s595 on cd895b59): a holder swing on a body dead here (puppet.lua aliveOnHolder).
function actors.puppetAliveOnHolder(data)
    local obj = type(data) == 'table' and data.obj or nil
    if not (obj and obj:isValid()) then return false end
    local key = refKeyOf(obj)
    if not puppetActors[key] then return false end
    if core.getRealTime() - (killedAt[key] or -1e9) <= STATS_REVIVE_GUARD_S then return false end
    local okd, dead = pcall(types.Actor.isDead, obj)
    if not (okd and dead) or actors.riseWaits(key) then return false end
    print(string.format('[mp] actor %s swings on its holder, dead here: stood up', tostring(obj.recordId)))
    actors.reviveLocal(obj, actors.raisedByScript(puppetActors[key].cellKey, key))
    return true
end
-- OT3-1063 (finding 158): CORPSES THIS CLIENT DISPOSED. The loot window's "Dispose of Corpse"
-- hides a content actor here (container.cpp, MP client: disabled, not deleted) and the engine
-- marks it (mp.takeDisposed). Deleted, it never came back on this engine: when the shared world
-- forgot the death (a respawn, a paced revive, OT3-641) the disposer saw no actor, while the
-- holder's copy walked and fought. Once a record of the cell composed after the disposal no
-- longer lists the death, the body is enabled again and stood up. A disposal the record still
-- lists stays hidden, as in vanilla. refKey -> { obj, cellKey, at }; bounded.
local disposed, disposedN, DISPOSED_MAX = {}, 0, 128
function actors.drainDisposed()
    if mp.isSystem() or not mp.takeDisposed then return end
    local ok, list = pcall(mp.takeDisposed)
    if not ok or type(list) ~= 'table' then return end
    local now = core.getRealTime()
    for _, o in ipairs(list) do
        pcall(function()
            if not o:isValid() then return end
            local key = refKeyOf(o)
            if not disposed[key] then
                if disposedN >= DISPOSED_MAX then return end
                disposedN = disposedN + 1
            end
            disposed[key] = { obj = o, cellKey = cellKeyOf(o.cell), at = now }
        end)
    end
end
local function undisposeForgotten(cellKey, listed, recAt)
    for key, d in pairs(disposed) do
        if d.cellKey == cellKey and not listed[key] and recAt - d.at > STATS_REVIVE_GUARD_S then
            disposed[key], disposedN = nil, disposedN - 1
            pcall(function()
                if not d.obj:isValid() then return end
                if not mp.undispose(d.obj) then return end -- a local toggle: no enable note
                print(string.format('[mp] disposed corpse %s stands again (death forgotten by the record of %s)', tostring(d.obj.recordId), tostring(cellKey)))
                local okd, dead = pcall(types.Actor.isDead, d.obj)
                if okd and dead then actors.reviveLocal(d.obj) end
            end)
        end
    end
end
actors._disposed = function() return disposed, disposedN end -- test handle

function actors.noteCellDeaths(cellKey, keys, raised)
    if actors.greetOld then actors.greetOld.heard = actors.greetOld.heard or 0 end -- finding 2003
    -- OT3-781: A RECORD THAT NO LONGER LISTS A DEATH HAS FORGOTTEN IT (respawnpace.ts). The mark
    -- that guards a recorded death against the holder's bars is the server's word; once a state
    -- send for its cell leaves the actor out, it is no longer that word (s595: B kept the first
    -- visit's mark after the server forgot Melar Baram's death, and the bar repair was refused).
    if not held[cellKey] then
        local listed = {}
        for _, wireKey in ipairs(keys or {}) do
            local o = objOfWireKey(wireKey)
            local okv, valid = pcall(function() return o and o:isValid() end)
            if okv and valid then listed[refKeyOf(o)] = true end
        end
        lastRecord[cellKey] = { listed = listed, at = core.getRealTime(), raised = raised } -- OT3-839
        actors.drainDisposed() -- finding 158
        undisposeForgotten(cellKey, listed, lastRecord[cellKey].at)
        for key, d in pairs(pendingDeaths) do -- finding 1493
            if d.cellKey == cellKey and not listed[key] and lastRecord[cellKey].at - d.at > STATS_REVIVE_GUARD_S then pendingDeaths[key] = nil end
        end
        for key, p in pairs(puppetActors) do
            if p.cellKey == cellKey and recordedDead[key] and not listed[key] then
                recordedDead[key], killedAt[key] = nil, nil
                print('[mp] recorded death forgotten by the record: ' .. tostring(key) .. ' in ' .. tostring(cellKey))
            end
            -- OT3-839: and a body still dead here stands up now, not on bars that may never change.
            if p.cellKey == cellKey and not listed[key] and p.obj and p.obj:isValid() then standIfForgotten(cellKey, key, p.obj) end
        end
    end
    -- The record answered the request broadcastCell sent once the cell had actors (#431):
    -- from here the holder's bars can go out. The grant's own request may be answered before
    -- the cell is loaded, when no key below resolves; that answer does not count.
    if held[cellKey] and held[cellKey].resynced then held[cellKey].recorded = true end
    if held[cellKey] and keys and #keys > 0 then
        local h = held[cellKey]
        h.cellKey, h.deathKeys, h.deathUntil = cellKey, keys, core.getRealTime() + DEATH_RETRY_SECONDS
    end
    for _, wireKey in ipairs(keys or {}) do
        local obj = objOfWireKey(wireKey)
        local okv, valid = pcall(function() return obj and obj:isValid() end)
        if not (okv and valid) then
            -- Not loaded here yet: nothing to key on. A held cell retries it (killRecorded);
            -- a viewer waits for its next WorldCellState.
        else
            local key = refKeyOf(obj)
            if held[cellKey] then
                -- We simulate this cell: the body dies for real, in its own Self context
                -- (dynamic stats are Self-gated; selfkill.lua is exactly that one write).
                if not types.Actor.isDead(obj) then actors.killHeld(held[cellKey], obj) end
            elseif puppetActors[key] then
                killRecorded1(obj, key) -- OT3-616: no OnDeath for a death we were not shown
            else
                actors.keepDeath(key, obj, cellKey)
            end
        end
    end
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
function actors.killActorByRecord(recordId)
    watchKillRecord = recordId
    for _, obj in ipairs(cellActors(deps.ownCellKeyFn())) do
        -- NOT A CORPSE, NOT ONE ALREADY DYING: the first match was always the same fish (the
        -- dead stay in the cell's list, and a kill lands at the END of the frame), so four
        -- kills killed one and the rest bit on (#158 s149).
        local okL, alive = pcall(function()
            return not types.Actor.isDead(obj) and types.Actor.stats.dynamic.health(obj).current > 0
                and not obj:hasScript('scripts/mp/selfkill.lua')
        end)
        if obj.recordId == recordId and okL and alive then
            -- Dynamic-stat writes are Self-gated: setting health from here silently fails
            -- (a pcall around it just hides the error). Attach a one-shot CUSTOM script to
            -- reach the actor's own Self context instead.
            local ok, err = pcall(function()
                obj:addScript('scripts/mp/selfkill.lua', {})
            end)
            if not ok then print('[mp] killActorByRecord: addScript failed: ' .. tostring(err)) end
            return ok
        end
    end
    return false
end
-- @testhook end

-- Snap service for actor puppets that diverged (routed here from global.lua's mpSnapRequest).
function actors.snapActor(actorKey, pos)
    local obj = ghosts.objOfKey(actorKey) or resolveRefKey(actorKey) -- OT3-274: 'g:<gid>' is a ghost
    if obj and obj:isValid() and not actors.isDisabled(obj) then -- OT3-1165: a snap never enables a body
        local cellArg = obj.cell and not obj.cell.isExterior and obj.cell.name or ''
        -- WITH ITS FACING. A snap that kept the old yaw left the body inside the 64 u gate,
        -- walking the new way while turned round (1% of walking NPCs on prod, 2026-10-23).
        local opts = type(pos.yaw) == 'number' and { rotation = util.transform.rotateZ(pos.yaw) } or nil
        actors.noteNpcMove(obj, 'snap', pos, cellArg) -- OT3-903
        retry.teleport(obj, cellArg, util.vector3(pos.x, pos.y, pos.z), nil, opts)
    end
end

-- OT3-291 (scriptorders.lua): the actor a relayed body names, and a player's body here (the
-- avatar on the peer, the puppet or our own player on a client).
actors.actorOf = function(data) return actorOf(data) end
function actors.scriptRise(obj) actors.scriptRisen[refKeyOf(obj)] = true end -- finding 630
-- Finding 2599, played on 28 December: SHE STOOD HERE ALREADY WHEN HER SCRIPT RAISED HER. Where she dies in a phase, the holder's own body is
-- stood up again at once (the death is the phase's), and nobody has been told of a rise yet. Her script's order a second later found her alive
-- and was not marked, so the pages took her for somebody forgotten: a death still unread behind an open pack was thrown away.
function actors.riseUntold(obj)
    local key = refKeyOf(obj)
    for _, cell in pairs(held) do
        local tracked = cell.actors and cell.actors[key]
        if tracked and tracked.dead then return true end
    end
    return false
end
function actors.playerObjOf(id)
    return deps and deps.playerObjOf and deps.playerObjOf(id) or nil
end

function actors.isPuppetedActor(obj)
    return puppetActors[refKeyOf(obj)] ~= nil
end

-- M5: the live epoch for a cell — ours when we hold it, otherwise whatever the server told
-- us via ActorAuthorityInfo. nil means "no legal value to send" (the server would drop it).
function actors.epochOf(cellKey)
    local mine = held[cellKey]
    if mine then return mine.epoch end
    return infoEpoch[cellKey]
end

function actors.isHolderOf(cellKey)
    return cellKey ~= nil and held[cellKey] ~= nil
end

-- Backlog 142: disposition and equipment go out on change only, so a player entering a
-- cell we hold never heard the persuasion that happened before they arrived (and their
-- next persuasion overwrote it). Forget the last-sent values for that cell; the next tick
-- re-sends every actor's current state to the room.
-- Finding 2762: `shift`: nobody came in, but somebody here sees another world now (they joined or left a party, a fight of
-- their own began or ended). Only whoever stands there twice, or in one of the worlds only, can look wrong to them.
function actors.catchUpCell(cellKey, shift)
    if next(held) ~= nil then -- finding 536: also a fight in the next cell, which they see
        for _, f in pairs(fightsHeld) do
            local ok, seen = pcall(function() return shared.cellsVisible(actors.cellKeyOfObj(f.obj), cellKey) end)
            if ok and seen then f.at = core.getRealTime() + FIGHT_AGAIN_S end
        end
    end
    local cell = cellKey and held[cellKey]
    if not cell then return end
    if variants.catchUp then variants.catchUp(cellKey) end
    for _, tracked in pairs(cell.actors) do
        if shift ~= true or actors.differs(cellKey, tracked.obj) then
            tracked.dispVal, tracked.equipFp = nil, nil
            tracked.mindStamp, tracked.gearStamp = nil, nil -- finding 610: read them again, too
            tracked.nextDisp, tracked.nextEquip = nil, nil -- finding 516: read at once, not on the next beat
            tracked.fxRefresh, tracked.nextFx, tracked.fxCatchUp = nil, nil, true -- OT3-1453: the newcomer hears the visible magic at once
            -- Finding 2762: a newcomer's own copy is whole, whoever comes from another world may hold any bars. The dead are in the record.
            if not tracked.dead and (shift == true or tracked.hurt) then
                tracked.statsFp, tracked.barStamp, tracked.nextStats, tracked.barsAgain = nil, nil, nil, true
            end
        end
    end
end

-- Does this actor of ours stand otherwise in one of the worlds that meet in the cell: a copy of it, or only some of them have it?
function actors.differs(cellKey, obj)
    if obj == nil then return false end
    if variants.hadCopy and variants.hadCopy(cellKey, obj.id) then return true end
    if not mp.refPhases then return false end
    local ok, tags = pcall(mp.refPhases, obj)
    return ok and type(tags) == 'table' and next(tags) ~= nil
end

-- A player who stands in `cellKey` sees another world from now on.
function actors.worldChanged(cellKey)
    if cellKey == nil then return end
    for ck in pairs(held) do
        if shared.cellsVisible(ck, cellKey) then actors.catchUpCell(ck, true) end
    end
end

-- Phase 4C: does ANYONE simulate this cell right now (the peer, in the one-peer model)?
-- Distinct from isHolderOf ("do I"). combat.lua asks this to decide whether a real melee
-- hit is forwarded (nobody simulating: degraded relay) or left to the avatar's own swing.
-- Does ANY cell we know of have a simulator? The first ActorAuthorityInfo of a session says
-- "this world is peer-simulated"; used to keep local runtime spawns off from then on.
function actors.anyHolder()
    return next(held) ~= nil or next(holderOfCell) ~= nil
end

-- OT3-1477: A NET ACTOR ANOTHER ENGINE SIMULATES IS A PUPPET FROM ITS FIRST FRAME. The peer's
-- runtime spawn (a script's PlaceAtMe the client asked for, a levelled creature) was built here by
-- objects.lua MP_ObjectPlace and left to the attach sweep (once a second, and only once the body
-- stood in our cell). A blow in that window was this engine's to apply: s1221 (59a34a14) struck
-- two of hunterScript's skaal_hunter the moment they appeared, they died HERE ONLY (no CombatHit
-- reached the peer, whose copies lived on), and hunter2Script's OnDeath ran huntercount down on a
-- death the world never had; a third was struck down here, stood up by its holder and killed for
-- real, so its OnDeath ran twice (huntersdead 12, huntercount -1: BM_Ceremony2 50 never came).
-- The body is puppeted as it is placed (the sweep and the pose path find the row and keep it).
-- Not on the peer, not in a cell we hold, and not with no simulator at all (degraded: ours to run).
function actors.puppetNetActor(obj, cellKey)
    if mp.isSystem() or not obj or type(cellKey) ~= 'string' or held[cellKey] then return false end
    local holder = holderOfCell[cellKey]
    if holder == nil and next(holderOfCell) == nil then return false end
    if holder ~= nil and holder == (deps and deps.ownIdFn and deps.ownIdFn()) then return false end
    local key = refKeyOf(obj)
    if puppetActors[key] then return true end
    local ok = pcall(function() obj:addScript('scripts/mp/puppet.lua', { actorKey = key }) end)
    if ok then puppetActors[key] = { obj = obj, cellKey = cellKey }; actors.dropRelayedFx(key, obj) end -- OT3-1453
    return ok
end

-- OT3-1478: A DISABLED CONTENT ACTOR OF A CELL THE PEER HOLDS IS ALREADY ITS PUPPET IN THE
-- ENGINE'S REGISTRY. Vanilla scripts Enable an actor and order it in the same frame (CO_12's
-- ColonyAssassin: "Capiton Popillius"->Enable, then ->StartCombat "Falco Galenus"; many ambush
-- scripts). The order reaches the peer only where MWMP::ordersPuppet holds, i.e. the ref is in
-- the puppet registry, and a disabled actor is not in world.activeActors, so no attach sweep
-- had marked it: the fight ran on this client alone (s1341 leg 2, 27d39a14). Only the registry
-- mark (mp.setPuppet) is set here -- puppet.lua attaches at the first sweep after the enable --
-- and it is undone when the cell is ours, the holder is lost, or the actor left the cell.
actors.premarked = {} -- refKey -> { obj, cellKey }

local function premarkList(cell)
    local out = {}
    for _, ty in ipairs({ types.NPC, types.Creature }) do
        local ok, list = pcall(function() return cell:getAll(ty) end)
        if ok and list then for _, o in ipairs(list) do out[#out + 1] = o end end
    end
    return out
end

local function cellOfKey(cellKey)
    local x, y = cellKey:match('^(-?%d+),(-?%d+)$')
    local ok, c
    if x then ok, c = pcall(world.getExteriorCell, tonumber(x), tonumber(y))
    else ok, c = pcall(world.getCellByName, cellKey) end
    if ok then return c end
    return nil
end

function actors.premarkDisabled(cellKey)
    if mp.isSystem() or type(cellKey) ~= 'string' or held[cellKey] or not mp.setPuppet then return 0 end
    local holder = holderOfCell[cellKey]
    if holder == nil or holder == (deps and deps.ownIdFn and deps.ownIdFn()) then return 0 end
    local cell = cellOfKey(cellKey)
    if not cell then return 0 end
    local n = 0
    for _, obj in ipairs(premarkList(cell)) do
        local ok, take = pcall(function()
            return obj:isValid() and obj.contentFile ~= nil and obj.enabled == false and obj.count ~= 0
        end)
        local key = ok and take and refKeyOf(obj) or nil
        if key and not puppetActors[key] and not actors.premarked[key] then
            if pcall(mp.setPuppet, obj, true) then
                actors.premarked[key] = { obj = obj, cellKey = cellKey }
                n = n + 1
            end
        end
    end
    return n
end

-- The 3x3 exterior grid about ownCell (an interior: itself).
function actors.premarkNeighbours(ownCell)
    local x, y = ownCell:match('^(-?%d+),(-?%d+)$')
    if not x then return actors.premarkDisabled(ownCell) end
    local n = 0
    for dx = -1, 1 do
        for dy = -1, 1 do
            n = n + actors.premarkDisabled(tostring(math.floor(tonumber(x)) + dx) .. ',' .. tostring(math.floor(tonumber(y)) + dy))
        end
    end
    -- An actor premarked in a cell it no longer stands in (moved, deleted) is unmarked.
    -- One puppet.lua took over is no longer ours to unmark.
    for key, p in pairs(actors.premarked) do
        local ok, still = pcall(function() return p.obj:isValid() and cellKeyOf(p.obj.cell) == p.cellKey end)
        if puppetActors[key] then
            actors.premarked[key] = nil
        elseif not (ok and still) then
            pcall(mp.setPuppet, p.obj, false)
            actors.premarked[key] = nil
        end
    end
    return n
end

-- nil: every cell (the holder is lost).
function actors.unpremark(cellKey)
    for key, p in pairs(actors.premarked) do
        if cellKey == nil or p.cellKey == cellKey then
            if not puppetActors[key] then pcall(mp.setPuppet, p.obj, false) end
            actors.premarked[key] = nil
        end
    end
end

function actors.hasHolder(cellKey)
    return cellKey ~= nil and (held[cellKey] ~= nil or holderOfCell[cellKey] ~= nil)
end

function actors.cellKeyOfObj(obj)
    return cellKeyOf(obj.cell)
end

-- Finding 1796: an enemy led far away goes home (strayhome.lua says why and when). Fields, as placeheal below.
actors.strayhome = require('scripts.mp.strayhome')
actors.strayRows, actors.strayAt = actors.strayhome.rows(), 0
function actors.strayRule()
    return mp.isSystem() and deps ~= nil and deps.strayHomeFn ~= nil and deps.strayHomeFn() == true
end
function actors.spotOf(obj)
    local ok, s = pcall(function()
        local p = obj.position
        return { cell = cellKeyOf(obj.cell), out = obj.cell.isExterior == true, x = p.x, y = p.y, z = p.z, rotZ = obj.rotation:getYaw() }
    end)
    return ok and s.cell and s or nil
end
-- Only what attacks everybody on sight, belongs to everybody, and nothing else moves: no player's body, summon or
-- follower, no private copy or a quest's own spawn, and nobody with a script (it may stand where its story wants it) or
-- whom somebody else's script has sent (actors.sentByScript, scriptorders.lua).
actors.sentByScript = {} -- object id -> true
function actors.strays(obj)
    if actors.sentByScript[obj.id] then return false end
    local okF, base = pcall(function() return types.Actor.stats.ai.fight(obj).base end)
    if not okF or (tonumber(base) or 0) < forkrule.HOSTILE_FIGHT then return false end
    if variants.isVariant(obj) or puppetActors[refKeyOf(obj)] or forkrule.actorInfo(obj, types).phaseOnly then return false end
    if actors.playerOfHand(obj) ~= nil then return false end
    local okM, master = pcall(mp.summonerOf, obj)
    if okM and master then return false end
    local okS, script = pcall(world.mwscript.getLocalScript, obj)
    return okS and not script
end
function actors.strayFight(obj)
    local at = actors.spotOf(obj)
    if at and actors.strays(obj) then actors.strayhome.fight(obj.id, obj, at, core.getRealTime()) end
end
function actors.strayTick(now)
    if now - actors.strayAt < actors.strayhome.EVERY then return end
    actors.strayAt = now
    local eyes = {}
    for _, p in pairs(deps.puppetsFn and deps.puppetsFn() or {}) do
        local s = p.obj and actors.spotOf(p.obj)
        if s then eyes[#eyes + 1] = s end
    end
    for id, row in pairs(actors.strayhome.rows()) do
        local obj = row.obj
        local ok, count = pcall(function() return obj:isValid() and obj.count or nil end)
        local dead = ok and count and count > 0 and types.Actor.isDead(obj)
        if not (ok and count) or dead then
            actors.strayhome.forget(id)
        elseif count > 0 then -- 0: in the middle of a teleport
            local at = actors.spotOf(obj)
            -- In a cell let go it stands still, and a move from there would be told to nobody: at the next grant.
            if at and actors.isHolderOf(at.cell) then
                -- A follower of anybody's (a Command spell too, `w`), an escort, or on a walk that is not the one home: it is where it was sent.
                local ap = actors.aiPackageState(obj)
                if not actors.strays(obj) or ap and (ap.w or ap.t == 2 or ap.t == 3 or ap.t == 1 and row.leg == 0) then
                    actors.strayhome.forget(id)
                else
                    local what, to = actors.strayhome.judge(id, at, actors.inCombat(obj), eyes, now)
                    if what == 'home' then
                        local from = row.from
                        local cellArg = from.out and '' or from.cell
                        local pos = util.vector3(from.x, from.y, from.z)
                        print(string.format('[mp] %s (%s) was led from %s to %s and left there: home again',
                            tostring(obj.recordId), refKeyOf(obj), tostring(from.cell), tostring(at.cell)))
                        actors.noteNpcMove(obj, 'led away', pos, cellArg)
                        retry.teleport(row.obj, cellArg, pos, nil, { rotation = util.transform.rotateZ(from.rotZ) })
                        actors.strayhome.forget(id)
                    elseif what == 'walk' then
                        pcall(function() obj:sendEvent('RemoveAIPackages', 'Travel') end)
                        pcall(function()
                            obj:sendEvent('StartAIPackage', { type = 'Travel', cancelOther = false,
                                destPosition = util.vector3(to.x, to.y, to.z) })
                        end)
                    end
                end
            end
        end
    end
end

-- OT3-890: A PLACED NPC THAT FELL OFF ITS OWN SPOT GOES BACK ON IT (placeheal.lua). The peer's
-- Blatta Hateria lay in Ebonheart's harbour at z -154, straight under the longboat deck the ESM
-- places her on (86), in two quest matrix solo runs (fb598a53, 2771453d); nothing in the game
-- moves her, AI cannot climb her back, and the 5 s snapshot folded the fall into the cell doc, so
-- every later grant put her back in the sea. Holder only, content NPCs of the cells we hold,
-- checked before the snapshot reads them. Module fields, not locals: this chunk's local count is
-- near the 5.4 compiler's limit.
actors.placeheal = require('scripts.mp.placeheal')
actors.placeHealAt = 0

-- OT3-903: a content NPC's placement, its cell's water, and whether it still stands in the cell
-- it was placed in (nil for anything else: a runtime actor, a creature, a player's body).
function actors.placementOf(obj)
    local ok, npc = pcall(function() return obj.contentFile ~= nil and types.NPC.objectIsInstance(obj) end)
    if not (ok and npc) then return nil end
    local okP, placed, same, water = pcall(function()
        local c = obj.cell
        return obj.startingPosition, obj.startingCell == c, c and c.waterLevel
    end)
    if not (okP and placed) then return nil end
    return { x = placed.x, y = placed.y, z = placed.z }, same == true, type(water) == 'number' and water or nil
end

-- Finding 2901: does it stand on its spot for good? Outdoors, told to stay by its record, with no script (nolore
-- does nothing) and sent nowhere. The caravaners, shipmasters and guards on platforms and piers are such people.
-- `orig`: whom it stands for, when `obj` is a player's own copy (it has no placement itself).
function actors.keepsSpot(obj, orig)
    if not mp.keepsSpot or actors.sentByScript[obj.id] or orig and actors.sentByScript[orig.id] then return false end
    local ok, still = pcall(function()
        if not (obj.cell.isExterior and (orig or obj).startingCell.isExterior and mp.keepsSpot(obj)) then return false end
        local script = world.mwscript.getLocalScript(obj)
        return not script or string.lower(tostring(script.recordId)) == 'nolore'
    end)
    return ok and still == true
end

-- Does `toCell` (a teleport's cell argument) name the cell the body stands in?
function actors.sameCellArg(obj, toCell)
    if toCell == nil then return false end
    local ok, same = pcall(function()
        local c = obj.cell
        if c.isExterior then return toCell == '' end
        return string.lower(toCell) == string.lower(c.name or '')
    end)
    return ok and same == true
end

-- OT3-903: every move the mp scripts make of a content NPC on the sim peer is noted with its
-- source (placeheal.lastMove names it in the "fell off its spot" line); one whose target is
-- already under the NPC's own spot, in the cell it was placed in, is said at once.
function actors.noteNpcMove(obj, source, to, toCell)
    if not mp.isSystem() then return end
    local placed, same, water = actors.placementOf(obj)
    if not placed then return end
    local key = refKeyOf(obj)
    local okZ, z = pcall(function() return obj.position.z end)
    local toZ = type(to) == 'table' and type(to.z) == 'number' and to.z or nil
    actors.placeheal.noteMove(key, core.getRealTime(), source, okZ and z or nil, toZ)
    if not (toZ and same and actors.sameCellArg(obj, toCell)) then return end
    local under, drop = actors.placeheal.underSpot({ x = to.x, y = to.y, z = toZ }, placed, water)
    if under then
        print(string.format('[mp] npc %s (%s): a %s move puts it under its own spot: to (%.0f,%.0f,%.0f), placed at (%.0f,%.0f,%.0f), %.0f below',
            tostring(obj.recordId), tostring(key), tostring(source), to.x or 0, to.y or 0, toZ, placed.x, placed.y, placed.z, drop))
    end
end

-- OT3-903: an onGround move's z is the engine's trace, known once it lands (end of frame):
-- read it a moment later and say it when it dropped the body DROP or more.
actors.LANDING_READ_S = 0.3
function actors.watchLanding(obj, what, from)
    if not mp.isSystem() or not actors.placementOf(obj) then return end
    -- `from` is obj.position here: a util.vector3 (userdata in the engine), not a table.
    local okF, z0 = pcall(function() return from.z end)
    if not (okF and type(z0) == 'number') then return end
    local key, t0 = refKeyOf(obj), core.getRealTime()
    retry.again(function(last)
        if not last and (core.getRealTime() - t0 < actors.LANDING_READ_S or retry.pendingTeleport(obj)) then return false end
        local ok, z = pcall(function() return obj.position.z end)
        if not (ok and type(z) == 'number') then return true end
        actors.placeheal.noteLanded(key, z)
        if z0 - z >= actors.placeheal.DROP then
            print(string.format('[mp] npc %s (%s): %s dropped it from z %.0f to %.0f (%.0f down)',
                tostring(obj.recordId), tostring(key), tostring(what), z0, z, z0 - z))
        end
        return true
    end, 3)
end

-- OT3-903: THE POSE A GRANT PUTS A CONTENT NPC ON. The holder's 5 s ActorSnapshot reads every
-- body as it is, and placeheal needs two checks 2 s apart: a fall between two snapshots was
-- folded into the cell doc before it was healed, and every later grant (a re-anchor, a peer
-- restart, production's persisted world) teleported the NPC back under its spot -- into the
-- sea, for Blatta Hateria, at Ebonheart's harbour. A snapshot pose placeheal would call a fall
-- is not restored: the NPC goes on its placement, with a line said. Returns (pose, opts).
function actors.grantPose(obj, a, cellKey)
    local pose = { x = a.x, y = a.y, z = a.z }
    local placed, same, water = actors.placementOf(obj)
    local still = placed ~= nil and actors.keepsSpot(obj)
    if placed and (same or still) then
        local under, drop = actors.placeheal.underSpot(pose, placed, water, still)
        if under then
            local okR, rot = pcall(function() return obj.startingRotation end)
            print(string.format('[mp] npc %s (%s): the grant snapshot of %s has it at (%.0f,%.0f,%.0f), %.0f under its spot -> put on its spot (%.0f,%.0f,%.0f) instead',
                tostring(obj.recordId), tostring(refKeyOf(obj)), tostring(cellKey), pose.x, pose.y, pose.z, drop, placed.x, placed.y, placed.z))
            return placed, (okR and rot) and { rotation = rot } or nil
        end
    end
    return pose, { rotation = util.transform.rotateZ(a.rotZ or 0) }
end
function actors.placeHealOne(obj, cellKey, now)
    local ph = actors.placeheal
    -- Finding 2901, the rest: a player's own copy of one who stays on their spot has the spot of the one it stands for.
    local orig = variants.originalOf(obj)
    local home = orig or obj
    local okN, npc = pcall(function() return home.contentFile ~= nil and types.NPC.objectIsInstance(obj) end)
    if not (okN and npc) then return end
    local key = refKeyOf(home)
    if not key then return end
    if orig then key = key .. '|' .. tostring(variants.phaseOf(obj)) end
    local keeps = actors.keepsSpot(obj, orig)
    if orig and not keeps then ph.judge(key, now, nil); return end -- any other copy is where its player's quest or fight has it
    local okA, here = pcall(function()
        -- In the cell it was placed in: the placement means nothing in another (interiors share
        -- coordinates, and a scripted PositionCell moves a quest NPC for good).
        return obj.count ~= 0 and (keeps or obj.startingCell == obj.cell) and not retry.pendingTeleport(obj)
            and not types.Actor.isDead(obj) and not actors.inCombat(obj)
    end)
    local okP, placed, body = pcall(function() return home.startingPosition, obj.position end)
    if not (okA and here and okP and placed and body) then
        ph.judge(key, now, nil) -- mid-teleport, dead or fighting: nothing judged, the run restarts
        return
    end
    -- Finding 520: types.Actor.isSwimming refuses a global script's object, and the refusal read as "dry".
    local okS, _, swimming = pcall(mp.footing, obj)
    local okW, water = pcall(function() return obj.cell.waterLevel end)
    local verdict, drop = ph.judge(key, now, { x = body.x, y = body.y, z = body.z },
        { x = placed.x, y = placed.y, z = placed.z }, okS and swimming == true, okW and water or nil, keeps)
    if not verdict then return end
    local cell = held[cellKey]
    -- OT3-903: and what last moved it (a move's source and z, or none: a fall).
    local line = string.format('npc %s (%s) fell off its spot in %s: body at (%.0f,%.0f,%.0f)%s, placed at (%.0f,%.0f,%.0f), %.0f below; cell held %.0fs; %s',
        tostring(obj.recordId), tostring(key), tostring(cellKey), body.x, body.y, body.z,
        (okS and swimming == true) and ' swimming' or '', placed.x, placed.y, placed.z, drop,
        cell and cell.at and (now - cell.at) or -1, ph.lastMove(key, now))
    if verdict == 'heal' then
        local cellArg = obj.cell.isExterior and '' or obj.cell.name
        ph.noteMove(key, now, 'putback', body.z, placed.z)
        retry.teleport(obj, cellArg, placed, nil, { rotation = home.startingRotation })
        print(string.format('[mp] %s -> put back on its spot (%s in %ss)', line, guard.int(ph.heals(key)), guard.int(ph.HEAL_WINDOW)))
    else
        print(string.format('[mp] %s -> put back %s times in %ss already: left where it is', line, guard.int(ph.MAX_HEALS), guard.int(ph.HEAL_WINDOW)))
    end
end
function actors.placeHealTick(now, byCell)
    if not mp.isSystem() or now - actors.placeHealAt < actors.placeheal.EVERY then return end
    actors.placeHealAt = now
    for cellKey in pairs(held) do
        for _, obj in ipairs(byCell[cellKey] or {}) do
            guard.entry('actors.placeHealOne', actors.placeHealOne, obj, cellKey, now)
            if mp.footing then guard.entry('actors.voidHealOne', actors.voidHealOne, obj, cellKey, now) end
        end
    end
    actors.voidheal.sweep(now)
end

-- Finding 519: ANY LIVING ACTOR OF A HELD CELL WITH NOTHING BELOW IT is put back (voidheal.lua).
actors.voidheal = require('scripts.mp.voidheal')

-- The spots a lost body can go to, best first: { where it was last over a floor, beside the player it was
-- made for, its placement, the land above it, beside the nearest player in the cell (never for an actor
-- in the cell it is placed in) }.
function actors.voidSpots(obj, key, cellKey)
    local out, cell, p = {}, obj.cell, obj.position
    local function add(what, x, y, z, rotation) out[#out + 1] = { what = what, x = x, y = y, z = z, rotation = rotation } end
    local spot = actors.voidheal.spot(key, cellKey)
    if spot then add('where it last stood', spot.x, spot.y, spot.z) end
    local bornFor, near, nearD = actors.voidheal.bornFor(key), nil, nil
    for id, a in pairs(deps.puppetsFn and deps.puppetsFn() or {}) do
        local body = a.obj
        if body and body:isValid() and cellKeyOf(body.cell) == cellKey then
            local q = body.position
            local d = id == bornFor and -1 or (q.x - p.x) ^ 2 + (q.y - p.y) ^ 2
            if not nearD or d < nearD then near, nearD = body, d end
        end
    end
    local function beside()
        local x, y, z = mp.spotBeside(near, 1, 128)
        if x then add('beside a player', x, y, z) end
    end
    if nearD == -1 then beside() end
    local placed = obj.contentFile ~= nil and obj.startingCell == cell
    if placed then
        local at = obj.startingPosition
        add('its placement', at.x, at.y, at.z, obj.startingRotation)
    end
    if cell.isExterior then add('the land above it', p.x, p.y, 0) end -- onGround starts at the land's height
    if near and nearD ~= -1 and not placed then beside() end
    return out
end

function actors.voidHealOne(obj, cellKey, now)
    local carried = mp.footing(obj)
    if carried == nil then return end -- not simulated now: it does not fall
    local vh, key = actors.voidheal, refKeyOf(obj)
    if not key then return end
    if not carried and (obj.count == 0 or retry.pendingTeleport(obj) or types.Actor.isDead(obj)) then return end
    local pos = obj.position
    local verdict = vh.judge(key, now, pos, cellKey, carried)
    if not verdict then return end
    local line = string.format('[mp] %s (%s) fell out of the world in %s: body at (%.0f,%.0f,%.0f)',
        tostring(obj.recordId), tostring(key), tostring(cellKey), pos.x, pos.y, pos.z)
    if verdict == 'gaveup' then
        print(line .. string.format(' -> put back %s times in %ss already: left for now', guard.int(vh.MAX_HEALS), guard.int(vh.HEAL_WINDOW)))
        return
    end
    local spots = actors.voidSpots(obj, key, cellKey)
    local to = spots[math.min(vh.heals(key) + 1, #spots)]
    if not to then return end -- an interior with nobody in it: nobody misses it yet
    vh.healed(key, now)
    retry.teleport(obj, obj.cell.isExterior and '' or obj.cell.name, util.vector3(to.x, to.y, to.z), nil,
        { rotation = to.rotation, onGround = true })
    print(line .. string.format(' -> %s (%.0f,%.0f,%.0f)', to.what, to.x, to.y, to.z))
end

-- The cells this process holds, resolved (objects.lua polls their doors, #289).
function actors.heldCells()
    local out = {}
    for key in pairs(held) do
        local x, y = key:match('^(-?%d+),(-?%d+)$')
        local ok, c
        if x then ok, c = pcall(world.getExteriorCell, tonumber(x), tonumber(y))
        else ok, c = pcall(world.getCellByName, key) end
        if ok and c then out[#out + 1] = c end
    end
    return out
end

-- --------------------------------------------------------------- tick

-- The cell an actor's puppet belongs to: where MP_ActorCellChange sent it while that move is
-- this frame's or the last, or still queued in retry.lua; otherwise where it stands.
function actors.cellKeyFor(key, obj)
    local m = movedTo[key]
    if m and (frameNo - m.frame <= 1 or retry.pendingTeleport(obj)) then return m.cellKey end
    movedTo[key] = nil
    return cellKeyOf(obj.cell)
end

-- Finding 1460: the cell a body stands in, or is on its way to.
function actors.bodyCell(obj)
    local ok, at = pcall(function() return actors.cellKeyFor(refKeyOf(obj), obj) end)
    return ok and type(at) == 'string' and string.lower(at) or nil
end

-- OT3-278: each part runs isolated (guard.step / guard.entry): one throwing cell stopped the
-- broadcast for every later cell and the snapshot, and a throwing variants/ghosts tick took the
-- attach sweep and the held-cell broadcast with it.
-- Finding 2533: how many of the engine's phase marks are in use, for a run's log (server triage.ts: debug on a real server).
-- The most since it was last asked, so a short crowd is not missed; said when it has changed, once a second at most.
function actors.marksTick(now)
    if now < (actors.marksAt or 0) then return end
    actors.marksAt = now + 1
    local n, of = mp.takePhaseMarks()
    if n == actors.marksSaid then return end
    actors.marksSaid = n
    print(string.format('[mp] phase marks in use: %d of %d', n, of))
end
function actors.rowValid(row) return row.obj:isValid() end

function actors.tick(now)
    guard.step('actors.flushSettlingMoves', actors.flushSettlingMoves, now)
    if onDeathWatch[1] then guard.step('actors.onDeathWatchTick', onDeathWatchTick, now) end
    guard.step('actors.variants.tick', variants.tick, now) -- OT3-268
    if actors.heldOrdersTick then guard.step('scriptorders.heldTick', actors.heldOrdersTick, now) end -- finding 630 (scriptorders.lua)
    guard.step('actors.ghosts.tick', ghosts.tick, now) -- OT3-274: ghost fades
    if mp.takePhaseMarks and mp.isSystem() then guard.step('actors.marksTick', actors.marksTick, now) end
    if pendingRevives[1] then guard.step('actors.reviveRetryTick', actors.reviveRetryTick) end -- OT3-781
    if next(actors.giftsDue) ~= nil then guard.step('actors.giftsTick', actors.giftsTick) end -- finding 2293
    if actors.greetOld then guard.step('actors.greetingsTick', actors.greetingsTick, now) end -- finding 2003
    if next(fightsHeld) ~= nil then guard.step('actors.fightsAgain', actors.fightsAgain, now) end -- finding 536
    if next(actors.turned) ~= nil then guard.step('actors.turnBack', actors.turnBack, now) end -- OT3-3569
    guard.step('actors.drainDisposed', actors.drainDisposed) -- finding 158: stamped when disposed
    if next(doneWaiting) then guard.step('actors.drainDoneWaiting', actors.drainDoneWaiting) end -- finding 703
    if next(actors.walksWaiting) then guard.step('actors.walksWaitTick', actors.walksWaitTick, core.getRealTime()) end -- finding 708
    if next(actors.fightsWaiting or {}) then guard.step('actors.fightsWaitTick', actors.fightsWaitTick, core.getRealTime()) end -- finding 862
    frameNo = frameNo + 1
    -- Non-holder: keep trying to puppet our cell's actors. Attaching ONLY on
    -- MP_ActorAuthorityInfo loses the race — that event lands on our PlayerCellChange,
    -- while the cell's actors are still streaming in, so cellActors() is empty or partial
    -- and nothing gets attached. (Symptom: authority elected fine, actors visible on both
    -- clients, yet the non-holder's NPCs ran their own AI and drifted hundreds of units.)
    -- attachActorPuppets is per-key idempotent, so re-running it is cheap and also picks up
    -- actors that spawn or wander in later.
    if now >= nextAttachSweep then
        nextAttachSweep = shared.nextBeat(now, 'attach')
        local ownCell = deps.ownCellKeyFn()
        local holder = ownCell and holderOfCell[ownCell]
        if ownCell and holder and holder ~= deps.ownIdFn() and not held[ownCell] then
            guard.step('actors.attachActorPuppets', attachActorPuppets, ownCell)
        end
        -- OT3-1478: the neighbouring exterior cells' disabled actors too (CO_12's assassins
        -- stand in -25,19 while the player may be in -24,19).
        if ownCell then guard.step('actors.premarkNeighbours', actors.premarkNeighbours, ownCell) end
        if ownCell and next(pendingDeaths) ~= nil then guard.step('actors.keptDeathsTick', actors.keptDeathsTick, ownCell) end
    end

    -- Holder broadcast loop: EVERY frame. The rate is set by the peer's own framerate cap
    -- (settings.cfg, written by the server), which is the only thing that should decide it.
    --
    -- There used to be a BROADCAST_HZ gate here, and it was a rate LIMITER for a 60fps browser
    -- client holding a cell. No client can hold a cell any more — only the sim peer — so the
    -- gate had nothing left to limit, and it actively hurt: a 66.7ms threshold checked on the
    -- peer's 50ms frames only cleared every SECOND frame, so a "15 Hz" stream was really 10 Hz,
    -- and the interpolator's 100ms render delay had no jitter margin left at that spacing.
    -- One knob, on the server, instead of two that alias against each other.
    -- Finding 618: before the scan. What it does (a teleport zeroes the count at once) is what the rows must say.
    for _, cell in pairs(held) do
        if cell.deathKeys then guard.entry('actors.killRecorded', killRecorded, cell, now) end
    end
    local okB, byCell = guard.entry('actors.actorsByCell', function() return next(held) and actorsByCell(true) or nil end)
    byCell = okB and byCell or {}
    if next(actors.departing) ~= nil then guard.step('actors.departTick', actors.departTick, now) end -- finding 068
    for cellKey, cell in pairs(held) do
        if cell.waiting and byCell[cellKey] then guard.entry('actors.applyWaiting', actors.applyWaiting, cellKey, cell, byCell[cellKey], frameNo) end
        if cell.settling then byCell[cellKey] = actors.withoutSettling(cell, byCell[cellKey], frameNo) end
        guard.entry('actors.broadcastCell', broadcastCell, cellKey, cell.epoch, cell, now, byCell[cellKey] or {})
    end
    if next(actors.strayRows or {}) ~= nil then guard.step('actors.strayTick', actors.strayTick, now) end -- finding 1796
    guard.step('actors.placeHealTick', actors.placeHealTick, now, byCell) -- OT3-890: before the snapshot folds a fall
    if now - lastSnapshot >= SNAPSHOT_SECONDS then
        lastSnapshot = now
        actors.snapQueue = {}
        for cellKey in pairs(held) do actors.snapQueue[#actors.snapQueue + 1] = cellKey end
        actors.snapsPerFrame = math.max(8, math.ceil(#actors.snapQueue / 40)) -- finding 612: all within 2 s
    end
    -- OT3-2337: no scan, no snapshot. One with nobody in it would take the place of the cell's last one on the server.
    for _ = 1, okB and actors.snapQueue and actors.snapsPerFrame or 0 do
        local cellKey = table.remove(actors.snapQueue)
        if not cellKey then actors.snapQueue = nil; break end
        local cell = held[cellKey] -- nil: let go since
        if cell then guard.entry('actors.snapshotCell', snapshotCell, cellKey, cell.epoch, byCell[cellKey] or {}) end
    end
    if next(pendingLoad) ~= nil and now - lastLoadCheck >= 0.5 then
        lastLoadCheck = now
        guard.step('actors.reportLoaded', actors.reportLoaded)
    end

    if now >= nextMirror then
        nextMirror = shared.nextBeat(now, 'mirror')
        -- OT3-278: a puppet row whose body is gone (cell unloaded, removed) is dropped; nothing
        -- else removed it, and the table grew for the life of the world.
        -- One walk, counted for the page on the way: a page that has been everywhere leads 750 bodies.
        local puppeted = 0
        for key, row in pairs(puppetActors) do
            local okV, v = pcall(actors.rowValid, row)
            if okV and v then puppeted = puppeted + 1 else puppetActors[key] = nil end
        end
        -- OT3-3714: the same for whom it served (a summon's time is up).
        local resting = 0
        for key, of in pairs(actors.offStage.of) do
            local okV, v = pcall(function() return of.obj:isValid() end)
            if not (okV and v) then actors.offStage.of[key], actors.offStage.last[key] = nil, nil
            elseif actors.offStage.last[key] and puppetActors[key] then resting = resting + 1 end
        end
        if not mp.isSystem() and resting ~= actors.offStage.told then
            actors.offStage.told = resting
            pcall(mp.set, 'servantsResting', string.format('%.0f', resting))
        end
        -- ...and a runtime actor we asked a name for, once its body is gone (count 0 is an
        -- expired summon, see broadcastCell): one row per spawn for the life of the peer.
        -- OT3-751: count 0 FOR A FRAME IS A TELEPORT (a summon carried through a door with its
        -- avatar): the engine gives the count back next frame (objectbindings.cpp). Dropped
        -- then, the row was gone when the body reappeared still unnamed, and it was asked a
        -- name a second time: two net objects for one body. Count 0 is gone only once it has
        -- lasted NET_PENDING_GRACE_S; an invalid body is gone at once.
        for oid, o in pairs(netPending) do
            local okV, valid = pcall(function() return o:isValid() end)
            local okC, cnt = pcall(function() return o.count end)
            local gone = false
            if okV and not valid then
                gone = true
            elseif okV and okC and cnt == 0 then
                netPendingZero[oid] = netPendingZero[oid] or now
                gone = now - netPendingZero[oid] >= NET_PENDING_GRACE_S
            else
                netPendingZero[oid] = nil
            end
            if gone then netPending[oid], netPendingZero[oid] = nil, nil end
        end
        -- Re-assert server truth over any local engine death increments (see authKills).
        for refId, count in pairs(authKills) do
            if mp.getDeadCount(refId) ~= count then mp.setDeadCount(refId, count) end
        end
        -- Finding 611: THE REST IS FOR THE PAGE (window.omw.state). The peer has none: mp.set does
        -- nothing there, and it scanned every actor of every held cell three times to feed it.
        if mp.isSystem and mp.isSystem() then return end
        local ownCell = deps.ownCellKeyFn()
        -- Ids arrive over LSER as doubles: format as integers so "1" never reads as "1.0".
        local holderId = holderOfCell[ownCell]
        mp.set('authorityHolder', holderId and string.format('%.0f', holderId) or 'none')
        mp.set('isHolder', tostring(held[ownCell] ~= nil))
        -- OT3-2763: one question to the engine per person here (readBody), where each cost some 25, twice a second.
        local ownActors = ownCell and actorsByCell(true, true)[ownCell] or {}
        local rows = ownActors.rows or {}
        mp.set('actorCount', tostring(#ownActors))
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- Diagnostic: unfiltered active-actor census (distinguishes "filter too strict" from
        -- "content ships no actors"; the clean Example Suite ships none).
        local raw, census = 0, {}
        for _, obj in ipairs(world.activeActors) do
            raw = raw + 1
            local tag = types.Player.objectIsInstance(obj) and 'player'
                or (deps.isMpPuppetFn(obj) and 'mppuppet' or 'npc')
            census[#census + 1] = tag .. '@' .. tostring(cellKeyOf(obj.cell))
        end
        mp.set('activeActorsRaw', tostring(raw))
        pcall(function() mp.set('actorCensus', json.encode(census)) end) -- OT3-278: json.encode throws on a NaN
        -- @testhook end
        mp.set('puppetedActors', tostring(puppeted))
        mp.set('actorBatchesIn', tostring(batchesIn))
        -- Deterministic cross-client actor probe: world.activeActors is in engine-internal
        -- order, which differs per client, so key by recordId and sort. Scenarios compare
        -- the SAME record on both clients.
        local probe, probeN, probeD2 = {}, {}, {}
        -- far: past the engine's actor processing range (7168 u, the default) from us, where a
        -- puppet is hidden and frozen by the engine itself (actors.cpp) -- nothing anyone sees,
        -- so the page's NPC path/facing/no-pose telemetry leaves it out.
        local me = world.players[1]
        local mePos = me and me:isValid() and me.position
        for i, obj in ipairs(ownActors) do
            local rec, r = obj.recordId, rows[i]
            -- n: how many of this record stand in the cell. First-wins by record means two
            -- clients can be looking at DIFFERENT fish (s42 #117: slaughterfish_small 4859 u
            -- apart); a scenario compares records with n == 1 only.
            if probe[rec] then probe[rec].n = probe[rec].n + 1 end
            -- THE BODY THE HOLDER DRIVES, over a local-only twin of the same record: a twin
            -- stands still where the content placed it, and a scenario swung at it 150 u from
            -- the real NPC for a hundred swings (s157 #166: client 60 u, peer 153-213 u).
            local puppeted = puppetActors[r and r.key or refKeyOf(obj)] ~= nil
            -- OT3-897: THE NEAREST OF TWO, not the engine's first. s401 on 358f964e: Seyda
            -- Neen's placed mudcrab stood 200 u from both players and bit B, while the row was a
            -- shore spawn from -3,-9 that had wandered onto the cell's west edge 1150 u off (n = 2);
            -- both players walked and snapped to that one, crossed into -3,-9 after it, and the
            -- fight ended with no swing. The one beside the player is the one a player fights.
            local d2
            if mePos then local q = r or obj.position; d2 = (q.x - mePos.x) ^ 2 + (q.y - mePos.y) ^ 2 end
            if probe[rec] and actors.probePrefers(probe[rec].puppet == true, probeD2[rec], puppeted, d2) then
                local n = probe[rec].n
                probe[rec] = nil
                probeN[rec] = n
            end
            if not probe[rec] then
                local p = r or obj.position
                local id = r and r.id or obj.id
                local dead, yaw
                if r then dead, yaw = r.dead, r.yaw else dead, yaw = types.Actor.isDead(obj), obj.rotation:getYaw() end
                -- yaw: the drawn facing, which the page compares with the server's for the same
                -- NPC (telemetry npcFacing) -- "they do 180s as they walk" was invisible in
                -- every position metric (prod 2026-10-14).
                -- id/net: WHICH stream is this body's -- the page matches it to its own poses
                -- (telemetry npcPath), not to whichever actor happens to stand nearest.
                probe[rec] = { x = p.x, y = p.y, yaw = yaw, dead = dead, n = probeN[rec] or 1, puppet = puppeted,
                    id = id, net = deps.netIdOf and deps.netIdOf(obj, id) or nil,
                    far = (mePos and ((p.x - mePos.x) ^ 2 + (p.y - mePos.y) ^ 2) > 7168 * 7168)
                        or actors.offStage.last[r and r.key or refKeyOf(obj)] ~= nil or nil } -- OT3-3714: hidden and frozen as well
                probeD2[rec] = d2
                -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                -- z, guard and hp are read by scenarios alone.
                -- `guard` so a scenario can find the actor that is supposed to REACT to a
                -- bounty. Class is not otherwise visible from the harness, and "walks toward
                -- you when you are wanted" is only meaningful about a guard.
                local isGuard = false
                pcall(function() isGuard = types.NPC.record(obj).class == 'guard' end)
                -- hp is the HOLDER's view once mirrored (MP_Stats): a corpse the simulator
                -- reloaded alive reads dead here with hp climbing back up (s157).
                local hp = -1
                pcall(function() hp = types.Actor.stats.dynamic.health(obj).current end)
                -- OT3-278: enabled (true for every row: a disabled actor leaves activeActors, see
                -- actorProbeOff below) and fight (the AI Fight setting, modified value).
                local row = probe[rec]
                row.z, row.guard, row.hp = p.z, isGuard, hp
                row.enabled = obj.enabled
                -- OT3-903: where the HOLDER has this body (z of the newest pose), for a puppet.
                if puppeted then row.hz = (puppetActors[refKeyOf(obj)] or {}).hz end
                pcall(function() row.fight = types.Actor.stats.ai.fight(obj).modified end)
                -- OT3-1453: what draws it see-through (CharacterController::setVisibility: any
                -- Invisibility modifier = alpha 0.05 on a non-player; Chameleon fades it): the
                -- STATE, so a scenario catches a stale relayed effect whatever the renderer draws.
                pcall(function()
                    local fx = types.Actor.activeEffects(obj)
                    local iv, ch = fx:getEffect('invisibility'), fx:getEffect('chameleon')
                    row.inv = iv and iv.magnitude or 0
                    row.cham = ch and ch.magnitude or 0
                    -- OT3-1538 (s1581): an NPC puppet's own Light, and the alpha its Animation was last
                    -- given (mp.testActorFade: what the renderer draws), so a watcher proves the peer's
                    -- effect reached the puppet's MagicEffects AND the draw, not only the relay.
                    local li = fx:getEffect('light')
                    row.light = li and li.magnitude or 0
                    -- Finding 297 (s1700): Fire Shield (dagoth_ur_2's dagoth_ur_shield_01 while the
                    -- Heart he reads has countHits 0), as the holder's effects reach this body.
                    local fs = fx:getEffect('fireshield')
                    row.fshield = fs and fs.magnitude or 0
                end)
                if mp.testActorFade then
                    pcall(function()
                        local f = mp.testActorFade(obj)
                        local a = f and f:match(',([%-%d%.]+)$')
                        if a then row.alpha = tonumber(a) end
                    end)
                end
                -- @testhook end
            end
        end
        pcall(function() mp.set('actorProbe', json.encode(probe)) end) -- OT3-278: json.encode throws on a NaN
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- OT3-278: the DISABLED actors of the player's cell (a disabled ref is not in
        -- activeActors, so actorProbe cannot tell "disabled" from "out of range"). Content
        -- actors only, keyed by record: { enabled = false, fight = n }.
        local off = {}
        pcall(function()
            local cell = me and me:isValid() and me.cell
            if not cell then return end
            for _, t in ipairs({ types.NPC, types.Creature }) do
                for _, obj in ipairs(cell:getAll(t)) do
                    if obj:isValid() and not obj.enabled and obj.contentFile and not probe[obj.recordId] then
                        local f
                        pcall(function() f = types.Actor.stats.ai.fight(obj).modified end)
                        off[obj.recordId] = { enabled = false, fight = f }
                    end
                end
            end
        end)
        pcall(function() mp.set('actorProbeOff', json.encode(off)) end) -- OT3-278: json.encode throws on a NaN
        -- @testhook end
        if watchKillRecord then
            mp.set('killCountOf',
                watchKillRecord .. '=' .. string.format('%.0f', mp.getDeadCount(watchKillRecord)))
        end
    end
end

function actors.reset()
    -- Finding 1904: whom nobody drives (the simulator went before the line did) may be in a fight or a chase this page began
    -- itself. Those end here, too.
    for _, obj in ipairs(world.activeActors) do
        if not types.Player.objectIsInstance(obj) and not puppetActors[refKeyOf(obj)] then
            pcall(function() obj:sendEvent('RemoveAIPackages', 'Combat') end)
            pcall(function() obj:sendEvent('RemoveAIPackages', 'Pursue') end)
        end
    end
    -- Detach all puppets on session loss.
    for key, p in pairs(puppetActors) do
        if p.obj:isValid() then
            -- Send ONLY. Removing the script here destroys it before the queued MP_Detach is
            -- delivered (events land next frame, removeScript takes effect at once), so the
            -- puppet never runs the handler that re-enables AI — leaving mDisableAI set and
            -- every puppeted NPC frozen for good after a disconnect. The same trap is
            -- documented at the handoff site above; it just was not applied here. The puppet
            -- removes itself via mpPuppetDetached once AI is back on.
            actors.dropRelayedFx(key, p.obj) -- OT3-1453
            pcall(function() p.obj:sendEvent('MP_Detach', { lost = true }) end) -- finding 1904
        end
    end
    variants.reset() -- OT3-268
    actors.outfits, actors.giftsDue = {}, {} -- finding 2293
    -- OT3-278: the modifiers were the session's character's; the server replays them on entry.
    -- dispApplied stays: it is what the engine value still carries.
    dispMod, personalFor, actors.dispUnheard, actors.dispSaidAt, actors.dispUnsaid, actors.dispSoFar = {}, {}, {}, {}, {}, {}
    actors.personalOf, actors.personalBody = {}, {} -- finding 564
    held = {}
    holderOfCell = {}
    infoEpoch = {}
    puppetActors = {}
    actors.walksWaiting = {} -- finding 708: the next session is told again
    handedOff = {}
    -- OT3-278: session state too. objects.reset forgets every net id, so an actor still marked
    -- "asked" here was never named again after a reconnect (nobody saw it); a recorded move or
    -- death of the old session must not be applied to the next one.
    netPending = {}
    netPendingZero = {}
    movedTo = {}
    pendingDeaths = {}
    sawDie = {}
    actors.scriptRisen = {}
actors.risen = {} -- finding 529: refKey -> true: the server brings it back, its place is still to be given
    pendingRevives, killedAt, recordedDead = {}, {}, {} -- OT3-781
    netDeadAt, lastRecord = {}, {} -- OT3-839
    actors.greetingsOld() -- finding 2003
end

function actors.init(d)
    deps = d
    variants.init({ -- OT3-268
        ownIdFn = function() return deps.ownIdFn and deps.ownIdFn() or nil end,
        isHolderOf = function(cellKey) return actors.isHolderOf(cellKey) end,
        playerObjOf = function(id) return deps.playerObjOf and deps.playerObjOf(id) or nil end,
        aiSettings = actors.aiSettings,
        combatMemory = actors.combatMemory, -- OT3-562: the fight's GetAttacked ...
        aiPackageState = actors.aiPackageState, -- ... and GetTarget, for the phase's clients
        follow = followVariant, -- OT3-271
        takeHitPos = takeHitPos, -- finding 633
        blowNews = actors.blowNews, stoodUp = actors.stoodUp, -- finding 1977
        isStruck = function(obj) return actors.struck[refKeyOf(obj)] == true end, -- finding 2101
        lastBlowBy = actors.lastBlowBy, -- finding 639
        effectsOf = effectsDelta, effectsToPutBack = actors.effectsToPutBack, -- findings 864, 2764
        standPose = function(orig, p, cellKey) return actors.grantPose(orig, p, cellKey) end,
    })
    ghosts.init({ playerObjOf = function(id) return deps.playerObjOf and deps.playerObjOf(id) or nil end, -- OT3-274
        mayHurt = function(id) return deps.mayHurt ~= nil and deps.mayHurt(id) end }) -- finding 2523
end

return actors
