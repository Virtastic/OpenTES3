-- OT3-274 (P12): GHOSTS, on a viewer's client (GLOBAL context). Design: server/src/phase/ghosts.ts.
--
-- A player acting on something absent from OUR phase (another phase's fight, conversation,
-- escort, loot) is drawn translucent while it lasts (MP_PlayerGhost {id, on}); the ACTOR they act
-- on is drawn as a second, inert, translucent copy (MP_GhostActor {gid, of, cellKey, ref|net,
-- dead?} ... MP_GhostActorEnd {gid}). Our own solid copy of that NPC is never touched.
--
-- TRANSLUCENCY. A purely local Chameleon magnitude on the object: types.Actor.activeEffects(o)
-- :modify(n, 'chameleon') is a GLOBAL-context base modification (mwlua/magicbindings.cpp), and
-- the engine draws an actor with Chameleon at alpha clamp(1 - n/100, .25, .75)
-- (CharacterController::setVisibility -> Animation::setAlpha). Nothing goes on the wire (we are
-- not the avatar's owner nor the cell's holder), the peer never sees it, and modify(-n) takes it
-- off. Faded in and out over FADE_SECONDS in steps.
--
-- THE GHOST TARGET OBJECT. world.createObject(record) on THIS engine only: no net id, never
-- reported (actors.lua skips ghosts in its actor sweep), tagged with the phase key GHOST_PHASE
-- (mp.setRefPhases) while our own player is tagged VIEWER_PHASE: physics (movementsolver
-- phasesCollide), melee contact (combat.cpp phasesMeet) and projectiles (ProjectileConvexCallback)
-- then never meet between us and it, while it still stands on the world (untagged). Activation is
-- refused (activation handler -> false; quests.lua too), hits on it are cancelled (puppet.lua,
-- actorKey 'g:<gid>'), and the server refuses any request naming its id anyway. It is driven by
-- puppet.lua like any NPC puppet, from the ghost-addressed pose batch (entries `net = gid`,
-- gid >= GHOST_ID_BASE), and is removed when the subscription ends (after the fade).
local core = require('openmw.core')
local types = require('openmw.types')
local util = require('openmw.util')
local world = require('openmw.world')
local mp = require('openmw.mp')
local retry = require('scripts.mp.retry')

local ghosts = { handlers = {} }

ghosts.GHOST_ID_BASE = 0xF0000000
ghosts.GHOST_PHASE = '\0ghost'
ghosts.VIEWER_PHASE = '\0viewer'
-- OT3-278: the key a body that must not block this viewer is tagged with (see bodyKey).
ghosts.PLAYER_PHASE = '\0player'
-- OT3-1080: alpha 0.25, the engine's floor (character.cpp setVisibility clamps 1 - n/100 to
-- .25-.75). At 60 (alpha 0.4) a bystander took another player's private fight for a solid NPC he
-- could not hurt (live 2026-12-01: at another player's Vodunius Nuccius, his own solid copy back
-- at its post 394 u away). A ghost must read as a ghost at a glance; nothing else is added.
local CHAMELEON = 75
local FADE_SECONDS = 0.5

local deps = {} -- { playerObjOf(id) -> puppet object, mayHurt(id) -> may our player hurt that one now }
local players = {} -- playerId -> { want = bool, applied = n, obj }
local actorsG = {} -- gid -> { gid, of, cellKey, ref, net, recordId, dead, obj, applied, ending, endAt }
local byObj = {} -- ghost obj.id -> gid
local viewerTagged = false
-- OT3-531: ghost bodies on their way out whose remove() the engine refused (a teleport in flight
-- zeroes the count until the end of the frame: puppet.lua's snaps, the spawn's own placement).
-- retry.lua disabled them at once and removes them on a later frame; until then each still IS a
-- ghost (isGhost), so nothing adopts it as an NPC of its own.
local retired = {} -- obj.id -> obj
-- OT3-278: OTHER PLAYERS' BODIES ON THIS ENGINE. playerId -> { obj, key } -- the phase key the
-- body carries here (nil = untagged, solid). Two cases make a body intangible to us:
--   * it is a GHOST (MP_PlayerGhost on): GHOST_PHASE, like the ghost target copy -- it neither
--     blocks us nor takes our arrows/bolts/blows, and is not activatable (isGhost);
--   * PLAYERS DO NOT BLOCK PLAYERS (SessionWelcome.flags.playerCollision == false) while world
--     pvp is off: a stranger's body gets PLAYER_PHASE. Party members stay untagged so a heal bolt
--     still lands on them (we walk past them: phasefilter.hpp avatarBodiesPass, finding 688); with pvp on every body stays solid.
--     Finding 2523: untagged as well is whoever we may hurt (a duel, two flags, the Arena; MP_PvpPairs): our spell flies here,
--     and it went through an opponent who was not in our party.
-- Either way OUR body is tagged VIEWER_PHASE (setViewerTag): two tagged objects with disjoint
-- keys never meet (mwphysics/phasefilter.hpp), and an untagged one meets everything.
local bodies = {}
local ghostObj = {} -- obj.id -> playerId while that body is a ghost
local partyIds = {} -- playerId -> true: members of our party (PartyState)
local lastTick = nil

function ghosts.init(d)
    deps = d or {}
    -- Last word on activating a ghost: refused (handlers run newest first; false cancels).
    pcall(function()
        local I = require('openmw.interfaces')
        local refuse = function(obj) if ghosts.isGhost(obj) then return false end end
        I.Activation.addHandlerForType(types.NPC, refuse)
        I.Activation.addHandlerForType(types.Creature, refuse)
    end)
end

function ghosts.isGhostNet(n) return type(n) == 'number' and n >= ghosts.GHOST_ID_BASE end
function ghosts.isGhost(obj, id) -- `id`: obj.id, when the caller has it (finding 618)
    if not obj then return false end
    if id then return byObj[id] ~= nil or ghostObj[id] ~= nil end
    local ok
    ok, id = pcall(function() return obj.id end)
    return ok and id ~= nil and (byObj[id] ~= nil or ghostObj[id] ~= nil)
end

local function valid(obj)
    if not obj then return false end
    local ok, v = pcall(function() return obj:isValid() and obj.count > 0 end)
    return ok and v == true
end
-- OT3-531: the object still exists. NOT valid(): a body mid-teleport reads count 0 for that
-- frame and is very much still standing there.
local function alive(obj)
    if not obj then return false end
    local ok, v = pcall(function() return obj:isValid() end)
    return ok and v == true
end

-- Move the object's local Chameleon toward `target`; returns the new applied amount.
local function stepAlpha(obj, applied, target, dt)
    if not valid(obj) or applied == target then return applied end
    local step = math.max(1, math.floor(CHAMELEON * dt / FADE_SECONDS + 0.5))
    local nextV = applied < target and math.min(target, applied + step) or math.max(target, applied - step)
    local ok = pcall(function() types.Actor.activeEffects(obj):modify(nextV - applied, 'chameleon') end)
    return ok and nextV or applied
end

local function setViewerTag(on)
    if on == viewerTagged then return end
    local me = world.players and world.players[1]
    if not me then return end
    if pcall(mp.setRefPhases, me, on and { ghosts.VIEWER_PHASE } or {}) then viewerTagged = on end
end

local function anyGhostActor() return next(actorsG) ~= nil end
local function anyTaggedBody()
    for _, b in pairs(bodies) do if b.key then return true end end
    return false
end
local function refreshViewerTag() setViewerTag(anyGhostActor() or anyTaggedBody()) end

-- ------------------------------------------------------------------ player bodies (OT3-278)

local function flags()
    local ok, net = pcall(require, 'scripts.mp.net')
    return ok and type(net) == 'table' and type(net.flags) == 'table' and net.flags or {}
end
function ghosts.setParty(data)
    partyIds = {}
    for _, m in ipairs(type(data) == 'table' and type(data.members) == 'table' and data.members or {}) do
        if type(m) == 'table' and type(m.playerId) == 'number' then partyIds[m.playerId] = true end
    end
end
function ghosts.inParty(id) return partyIds[id] == true end -- finding 1911
-- The key player `id`'s body should carry on this engine (nil = solid). Never on the sim peer:
-- its avatars are phase-tagged by the server's phases (global.lua applyAvatarPhase).
function ghosts.bodyKey(id)
    if mp.isSystem() then return nil end
    local p = players[id]
    if p and p.want then return ghosts.GHOST_PHASE end
    local f = flags()
    if f.playerCollision == false and f.pvp ~= true and not partyIds[id]
        and not (deps.mayHurt and deps.mayHurt(id)) then return ghosts.PLAYER_PHASE end
    return nil
end
local function applyBody(id, obj)
    local b = bodies[id]
    if not valid(obj) then
        if b then if b.obj then ghostObj[b.obj.id] = nil end bodies[id] = nil end
        return
    end
    local want = ghosts.bodyKey(id)
    if b and b.obj == obj and b.key == want then return end
    if b and b.obj and b.obj ~= obj then ghostObj[b.obj.id] = nil end
    if pcall(mp.setRefPhases, obj, want and { want } or {}) then
        bodies[id] = { obj = obj, key = want }
        ghostObj[obj.id] = (want == ghosts.GHOST_PHASE) and id or nil
    end
end
-- Every other player's body this engine draws (global.lua puppetTick, twice a second): `list`
-- is global.lua's puppets table (playerId -> { obj }).
function ghosts.syncBodies(list)
    if mp.isSystem() then return end
    for id, p in pairs(list or {}) do applyBody(id, p and p.obj) end
    for id, b in pairs(bodies) do
        if not (list and list[id]) then
            if b.obj then ghostObj[b.obj.id] = nil end
            bodies[id] = nil
        end
    end
    refreshViewerTag()
end
function ghosts.bodyTag(id) return bodies[id] and bodies[id].key or nil end

-- ------------------------------------------------------------------ ghost players

ghosts.handlers.MP_PlayerGhost = function(data)
    if type(data) ~= 'table' or type(data.id) ~= 'number' then return end
    local p = players[data.id]
    if data.on == true then
        if not p then p = { applied = 0 }; players[data.id] = p end
        p.want = true
    elseif p then
        p.want = false
    end
end

-- ------------------------------------------------------------------ ghost targets

local function resolveRef(data)
    local ref = data.ref
    local ok, v = pcall(function() return ref and ref:isValid() end)
    return (ok and v) and ref or nil
end

-- OT3-531 (s207/s208): the remove used to be skipped whenever valid() read count 0 -- a ghost whose
-- end landed on a frame with a teleport in flight -- and a refused remove() was lost in its
-- pcall. Either way the bookkeeping went and the body stayed: a solid-looking, inert copy of the
-- NPC (no longer isGhost), which actors.lua then adopted as an ordinary puppet. The bystander
-- saw the NPC twice for the rest of the session (s208: still standing after the party moved them
-- into a world where it is dead), and swung at the copy, whose puppet.lua still cancels every
-- hit (s207: "never died on A's screen").
local function removeGhost(g)
    local obj = g.obj
    if obj then
        local id = obj.id
        if alive(obj) then
            pcall(mp.setRefPhases, obj, {})
            if retry.remove(obj) then byObj[id] = nil else retired[id] = obj end
        else
            byObj[id] = nil
        end
    end
    actorsG[g.gid] = nil
    refreshViewerTag()
end

ghosts.handlers.MP_GhostActor = function(data)
    if type(data) ~= 'table' or not ghosts.isGhostNet(data.gid) then return end
    local g = actorsG[data.gid]
    if not g then
        g = { gid = data.gid, applied = 0 }
        actorsG[data.gid] = g
    end
    g.of, g.cellKey, g.ending = data.of, data.cellKey, false
    g.ref = data.ref or g.ref
    local src = resolveRef(data)
    if src then g.recordId = src.recordId end
    local wasDead = g.dead
    g.dead = data.dead == true
    setViewerTag(true)
    -- A corpse gets no pose: lay it down beside the player looting it (OT3-2718: it does not fall there once more).
    local fell = g.obj ~= nil
    if g.dead and not g.obj then
        local body = deps.playerObjOf and deps.playerObjOf(g.of)
        if valid(body) then local at = body.position
            ghosts.spawn(g, body.cell, util.vector3(at.x + 48, at.y, at.z), body.rotation) end
    end
    if g.dead and not wasDead and valid(g.obj) then pcall(function() g.obj:sendEvent('MP_Kill', { lies = not fell or nil }) end) end
end

ghosts.handlers.MP_GhostActorEnd = function(data)
    if type(data) ~= 'table' then return end
    local g = actorsG[data.gid]
    if not g then return end
    if not g.obj then removeGhost(g) return end
    g.ending = true -- fades out in tick, then goes
end

-- OT3-877 (s490): A GHOST COPY RUNS NO SCRIPT. world.createObject(record) of the NPC's own record
-- gave the copy the record's local MWScript, and it ran on the VIEWER's engine with the viewer as
-- the player. When A killed a phase-only Yngling Half-Troll, B (base phase) got the corpse ghost
-- (MP_GhostActor dead -> MP_Kill); the copy died on B's engine, its ynglingScript read OnDeath
-- and wrote B6_YnglingHort 70 into B's own journal, which B's client then reported as its own
-- (the server refused it as a bystander's, quest.kill_effect_bystander, but B's engine kept it).
-- With script classes off nothing gates OnDeath on a client; with them on any other line of the
-- script still ran. The copy is now made from a script-less copy of the record (one per source
-- record, made once: world.createRecord), so no local script ever runs on a ghost. If that copy
-- cannot be made, the original record is used and its OnDeath is muted (mp.muteOnDeath).
local inertRecords = {} -- source recordId -> script-less record id, or false (use the source)
function ghosts.inertRecordOf(recordId)
    local have = inertRecords[recordId]
    if have ~= nil then return have or recordId, have ~= false end
    local id = false
    for _, T in ipairs({ types.NPC, types.Creature }) do
        local okR, rec = pcall(function() return T and T.record and T.record(recordId) end)
        if okR and rec then
            local okS, script = pcall(function() return rec.mwscript end)
            if okS and (script == nil or script == '') then
                id = recordId -- nothing to strip
            else
                local okC, made = pcall(function()
                    return world.createRecord(T.createRecordDraft({ template = rec, mwscript = '' }))
                end)
                if okC and made and made.id then id = made.id
                else print('[mp] ghost: no script-less copy of ' .. tostring(recordId) .. ': ' .. tostring(made)) end
            end
            break
        end
    end
    inertRecords[recordId] = id
    return id or recordId, id ~= false
end

-- Create the local copy (no net id, tagged before it enters the cell, so its physics actor is
-- built with the mask).
function ghosts.spawn(g, cell, pos, rot)
    if g.obj or not g.recordId or not cell then return nil end
    local rid, inert = ghosts.inertRecordOf(g.recordId)
    local ok, obj = pcall(function() return world.createObject(rid, 1) end)
    if not (ok and obj) then return nil end
    -- OT3-877: a copy that kept its script never reads OnDeath here.
    if not inert and mp.muteOnDeath then pcall(mp.muteOnDeath, obj, true) end
    pcall(mp.setRefPhases, obj, { ghosts.GHOST_PHASE })
    g.obj = obj
    byObj[obj.id] = g.gid
    local cellArg = (cell.isExterior == false) and cell.name or ''
    pcall(function() obj:teleport(cellArg, pos, rot and { rotation = rot, onGround = g.onGround } or nil) end)
    pcall(function() obj:addScript('scripts/mp/puppet.lua', { actorKey = string.format('g:%.0f', g.gid) }) end)
    return obj
end

-- One entry of the ghost-addressed pose batch (actors.lua MP_ActorMoveBatch routes it here).
function ghosts.pose(e, now)
    local g = actorsG[e.net]
    if not g or g.ending then return end
    local known = g.obj ~= nil
    if not g.obj then
        local src = g.ref and resolveRef({ ref = g.ref })
        local cell = src and src.cell
        if not cell then
            local body = deps.playerObjOf and deps.playerObjOf(g.of)
            cell = valid(body) and body.cell or nil
        end
        if not ghosts.spawn(g, cell, util.vector3(e.x or 0, e.y or 0, e.z or 0), nil) then return end
    end
    if not valid(g.obj) then return end
    e.t = now
    e.actorKey = string.format('g:%.0f', g.gid)
    if known and mp.sendPose and mp.sendPose(g.obj, e) then return end -- in this frame (finding 1406, actors.sendPose)
    pcall(function() g.obj:sendEvent('MP_Pose', e) end)
end

-- A puppet's snap request names its key; 'g:<gid>' is ours (actors.snapActor). Built with %.0f:
-- the gid is a wire double, and tostring gives 'g:7.0' under Lua 5.4 (browser), 'g:7' on LuaJIT.
function ghosts.objOfKey(key)
    local gid = type(key) == 'string' and tonumber(key:match('^g:(%d+)$')) or nil
    local g = gid and actorsG[gid]
    return g and valid(g.obj) and g.obj or nil
end

-- ------------------------------------------------------------------ fades (actors.tick)

-- OT3-1078: THE PAGE MIRROR of what this viewer is shown (window.omw.state.ghostDump: the dump
-- below, e.g. 'g3=obj/75 p7=on/75'), said on change only. s639 proved the server's gauges and
-- said itself that nothing proved the ghost on the bystander's SCREEN; a scenario now reads this
-- (a ghost body exists, faded to Chameleon 75, OT3-1080) beside its screenshot.
local lastDumpSaid = nil
local function sayDump()
    local d = ghosts.dump()
    if d == lastDumpSaid then return end
    lastDumpSaid = d
    pcall(mp.set, 'ghostDump', d)
end

function ghosts.tick(now)
    local dt = lastTick and math.max(0, math.min(0.25, now - lastTick)) or 0
    lastTick = now
    for id, obj in pairs(retired) do -- OT3-531: forgotten once retry.lua has removed it
        if not alive(obj) or not retry.pendingRemove(obj) then retired[id] = nil; byObj[id] = nil end
    end
    if next(players) == nil and next(actorsG) == nil then sayDump() return end
    for id, p in pairs(players) do
        local obj = deps.playerObjOf and deps.playerObjOf(id)
        if obj ~= p.obj then p.obj, p.applied = obj, 0 end -- a new body: its alpha starts solid
        p.applied = stepAlpha(p.obj, p.applied, p.want and CHAMELEON or 0, dt)
        -- OT3-278: intangible while a ghost, from the first frame of the fade.
        local before = bodies[id] and bodies[id].key
        applyBody(id, obj)
        if (bodies[id] and bodies[id].key) ~= before then refreshViewerTag() end
        if not p.want and (p.applied == 0 or not valid(p.obj)) then players[id] = nil end
    end
    for _, g in pairs(actorsG) do
        if g.obj then
            g.applied = stepAlpha(g.obj, g.applied, g.ending and 0 or g.fade or CHAMELEON, dt)
            if g.ending and (g.applied == 0 or not valid(g.obj)) then removeGhost(g) end
        end
    end
    sayDump()
end

-- ------------------------------------------------------------------ tests

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- OT3-2475 (s2140, test hook ghosttest:): somebody to photograph, built like a ghost target. `kind`: 'ghost';
-- 'real', solid; 'cham', only chameleoned: those two without the ghost's tag. 'clear' ends them all.
ghosts.handlers.mpTestGhost = function(data)
    local base = ghosts.GHOST_ID_BASE + 0xF00000
    if data.look ~= nil then if mp.testCleanGhosts then mp.testCleanGhosts(data.look) end return end
    if data.kind == 'clear' then
        for gid in pairs(actorsG) do if gid >= base then ghosts.handlers.MP_GhostActorEnd({ gid = gid }) end end
        return
    end
    local gid = base
    while actorsG[gid] do gid = gid + 1 end
    ghosts.handlers.MP_GhostActor({ gid = gid })
    local g = actorsG[gid]
    g.recordId, g.fade, g.onGround = data.record, data.kind == 'real' and 0 or nil, true
    local obj = ghosts.spawn(g, world.players[1].cell, util.vector3(data.x, data.y, data.z), util.transform.rotateZ(math.rad(data.yaw)))
    if obj and data.kind ~= 'ghost' then pcall(mp.setRefPhases, obj, { ghosts.PLAYER_PHASE }) end
end
-- @testhook end

function ghosts.dump()
    local out = {}
    for id, p in pairs(players) do out[#out + 1] = string.format('p%.0f=%s/%.0f', id, p.want and 'on' or 'off', p.applied) end
    for gid, g in pairs(actorsG) do
        out[#out + 1] = string.format('g%.0f=%s/%.0f%s%s', gid - ghosts.GHOST_ID_BASE, g.obj and 'obj' or 'none', g.applied,
            g.dead and '/dead' or '', g.ending and '/ending' or '')
    end
    table.sort(out)
    return table.concat(out, ' ')
end
function ghosts.viewerTagged() return viewerTagged end
function ghosts.reset()
    for _, g in pairs(actorsG) do removeGhost(g) end
    for _, b in pairs(bodies) do if valid(b.obj) then pcall(mp.setRefPhases, b.obj, {}) end end
    -- A retired body keeps its pending remove in retry.lua; only our rows go.
    players, actorsG, byObj, lastTick, retired = {}, {}, {}, nil, {}
    bodies, ghostObj, partyIds = {}, {}, {}
    setViewerTag(false)
end

return ghosts
