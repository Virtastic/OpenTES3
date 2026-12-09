-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-724: A FINISHED CHARACTER NEVER REPLAYS THE OPENING. Morrowind's tutorial is driven by the
-- local scripts of the prison ship's, the dock's and the census office's actors (CharGenNameNPC,
-- CharGenWalkNPC, CharGenRaceNPC, CharGenClassNPC, ...). Their progress lives in their LOCALS,
-- which a single-player save keeps and nothing here does: every session is a fresh engine
-- (--skip-menu: chargenstate -1, every local 0), and a character's own creation is never filed
-- (quests.ts: nothing a player in creation writes is stored). So a finished character who stands
-- among those actors again -- restored where they logged out on the ship (#154), back through
-- the deck's trapdoor, walking back into the census office, near the dock guard -- meets
-- the opening at state 0: Jiub says his line and opens the NAME window, the escort walks up and
-- puts up the movement box, the dock guard takes the controls and opens the RACE window,
-- Socucius Ergalla takes the controls for the class interview.
--
-- Whether creation is over is the engine's own answer, chargenstate == -1 (CharGenDoorExit-
-- Captain sets it as you leave; a returning character boots with it). While that holds, each
-- opening actor's script in reach is put in the state vanilla leaves it in once the tutorial is
-- past it (the state its own script ends on: -1 / done 1), on THIS engine only. A character
-- still in creation (chargenstate >= 0) is never touched, so no step they have not done is
-- skipped. Never on the sim peer. A script that reads OnActivate is never given a done flag: once
-- it has polled OnActivate the engine holds the object's activation for it (RefData
-- Flag_SuppressActivate, cleared only by its own Activate), and a done flag that returns before
-- that call would leave the door or the papers dead for the session.
--
-- OT3-742: THE WAY OUT. The office's tutorial doors gate on what creation hands out, and on a
-- fresh engine they are as a new game leaves them: the hall door locked (100) until the door
-- guard sees "CharGen StatsSheet", the courtyard's door to the captain refusing without
-- "ring_keley" (CharGenDoorEnterCaptain), the captain's exit to the town refusing without
-- "bk_a1_1_caiuspackage" (CharGenDoorExitCaptain); the first room's own door to the dock is
-- locked 100 in the game itself. A finished character in the first room (in through the dock's
-- customs door, a relog there; not a jail release: OT3-743, that is the marker's own spot outdoors) who no longer carries
-- the papers, the ring or the package was held inside. While creation is over: the hall door is
-- unlocked on this engine (what the guard's script did in their own creation; the office is a
-- chargen cell, local-only), and the two captain doors take a finished character through
-- (seal.onDoorActivate: the activation is answered by the door's own destination, the script's
-- requirement is not asked again).
local seal = {}

-- script record id (lower case) -> the locals its own script ends on, written only when they differ.
seal.FINISHED = {
    chargennamenpc = { state = -1 },        -- Jiub: Say, then EnableNameMenu
    chargenwalknpc = { state = -1 },        -- the escort: AiTravel, the movement box, AiEscort
    chargenracenpc = { state = -1 },        -- the dock guard: DisablePlayerControls, EnableRaceMenu
    chargenclassnpc = { state = -1 },       -- Socucius Ergalla: DisablePlayerControls, the class interview
    chargendialoguemessage = { done = 1 },  -- the captain's "Press Activate to talk" box (not his dialogue `state`)
    chargencustomsdoor = { done = 1 },      -- the ship hatch's "look up at the hatch" box
    chargenfatiguebarrel = { done = 1 },    -- the courtyard barrel's map-menu box
    chargenjournalmessage = { done = 1 },   -- the "press Journal" box outside the office
    chargenbed = { done = 1 },              -- the bed's rest box (activation still opens the rest menu)
    chargendoorguardtalker = { done = 1 },  -- the hall guard's "no further until you have your papers" (OT3-742)
}

-- OT3-742: content refs (record id, lower case) unlocked on a finished character's engine.
seal.UNLOCK = { ['chargen door hall'] = true }
-- OT3-742: door scripts whose requirement a finished character is not asked again.
seal.PASS_DOORS = { chargendoorentercaptain = true, chargendoorexitcaptain = true }

seal.WINDOW_S = 10   -- how long after entering a cell its actors are checked (cells stream in)
seal.RESCAN_S = 0.5

-- OT3-1063 (finding 268): THE OPENING'S LOOT IS TAKEN ONCE. The two chargen rooms are local-only
-- (objects.lua: nothing in them is reported or replayed), and every session is a fresh engine,
-- so for a character whose creation is over they came back fully stocked at every login: the
-- census office's lock-practice chest (31 gold) and smuggler's chest (random gold), the
-- apprentice pick, the dagger, the silverware, the potions, the ship's crates and barrels. A
-- relog was a free restock, for each friend, forever (vanilla: what you leave is there, what you
-- take is gone, once). On a session that did NOT see this character's creation (the engine booted
-- with chargenstate -1: a returning character), the first time each chargen room is loaded its
-- content-file items and the stock of its content-file containers are removed, on this engine
-- only. Seyda Neen's evidence chest (stolen_goods, filed by the server: OT3-779) is never
-- touched, nor anything not from a content file, nor anything once the room has been stripped
-- this session (an item the player then drops or stows there is theirs for the session). The
-- session that runs creation keeps the room as the player left it, as before.
seal.KEEP_CONTAINERS = { stolen_goods = true }
-- Finding 269: a KEY is a way in, not loot (the office's key_sn_warehouse opens the Census and
-- Excise Warehouse for the rest of the game). Stripping it took that way for good from every
-- character who skipped it during creation; a key taken again in a later session is a duplicate
-- of no value. env.isKey(obj) tells keys (types.Miscellaneous isKey); without it none are kept.
local function isKey(env, obj)
    if not env.isKey then return false end
    local ok, k = pcall(env.isKey, obj)
    return ok and k == true
end

local state = { cellKey = nil, untilT = 0, nextT = 0, written = 0, log = {}, sawCreation = false, stripped = {} }
seal._state = state -- test handle

function seal.reset()
    state.cellKey, state.untilT, state.nextT, state.written = nil, 0, 0, 0
    state.sawCreation, state.stripped = false, {}
end

-- Finding 268: strip one chargen room's loot (see seal.KEEP_CONTAINERS above). env.item and
-- env.container are types.Item and types.Container; without them nothing is stripped. Returns
-- how many objects were emptied or removed, or nil when the room has no objects yet (streaming).
function seal.stripRoom(cell, env)
    if not (env.item and env.container) then return 0 end
    local okA, list = pcall(function() return cell:getAll() end)
    if not okA or not list or #list == 0 then return nil end
    local n = 0
    for _, obj in ipairs(list) do
        local okF, cf = pcall(function() return obj.contentFile end)
        local okR, rid = pcall(function() return string.lower(tostring(obj.recordId)) end)
        if okF and cf ~= nil and okR then
            if env.container.objectIsInstance(obj) then
                if not seal.KEEP_CONTAINERS[rid] then
                    local okC, inv = pcall(env.container.content, obj)
                    if okC and inv then
                        pcall(function() inv:resolve() end)
                        local okI, items = pcall(function() return inv:getAll() end)
                        local any = false
                        if okI and items then
                            for _, it in ipairs(items) do
                                if not isKey(env, it) and pcall(function() it:remove() end) then any = true end
                            end
                        end
                        if any then n = n + 1 end
                    end
                end
            elseif env.item.objectIsInstance(obj) and not isKey(env, obj) then
                local okE, en = pcall(function() return obj.enabled end)
                if (not okE or en ~= false) and pcall(function() obj:remove() end) then n = n + 1 end
            end
        end
    end
    state.log[#state.log + 1] = string.lower(tostring(cell.name)) .. '.stripped:' .. n
    print('[mp] chargenseal: ' .. tostring(cell.name) .. ': ' .. n .. ' loot objects taken away (a returning character; finding 268)')
    return n
end

-- Put one object's opening script in its finished state. Returns how many locals were written.
-- `getLocalScript` is world.mwscript.getLocalScript (injected for the tests).
function seal.sealObject(obj, getLocalScript)
    local okS, script = pcall(getLocalScript, obj)
    if not okS or not script then return 0 end
    local okR, rid = pcall(function() return string.lower(tostring(script.recordId)) end)
    local fin = okR and seal.FINISHED[rid] or nil
    if not fin then return 0 end
    local n = 0
    for var, val in pairs(fin) do
        local okV, cur = pcall(function() return script.variables[var] end)
        if okV and cur ~= nil and cur ~= val then
            if pcall(function() script.variables[var] = val end) then n = n + 1 end
        end
    end
    if n > 0 then
        local line = string.format('%s.%s', tostring(obj.recordId), rid)
        state.log[#state.log + 1] = line
        print('[mp] chargenseal: ' .. line .. ' set to its finished state (creation is over)')
    end
    return n
end

-- OT3-742: unlock one of seal.UNLOCK. env.lockable is types.Lockable. Returns 1 when unlocked.
function seal.unlockObject(obj, env)
    local okR, rid = pcall(function() return string.lower(tostring(obj.recordId)) end)
    if not (okR and seal.UNLOCK[rid]) then return 0 end
    local okL, locked = pcall(function() return env.lockable.isLocked(obj) end)
    if not (okL and locked) then return 0 end
    if not pcall(env.lockable.unlock, obj) then return 0 end
    state.log[#state.log + 1] = rid .. '.unlocked'
    print('[mp] chargenseal: ' .. rid .. ' unlocked (creation is over)')
    return 1
end

-- OT3-742: an I.Activation handler for doors. A finished character activating one of the
-- captain's tutorial doors goes through it: the door's own destination, as an unscripted door
-- would take them. Returns false when it handled the activation (the engine's, and so the
-- script's, is skipped), nil otherwise. env: { isSystem, player, chargenState, getLocalScript,
-- door (types.Door), lockable (types.Lockable), teleport(actor, cell, pos, rot) }.
function seal.onDoorActivate(door, actor, env)
    if env.isSystem or not actor or actor ~= env.player then return nil end
    local okC, cs = pcall(env.chargenState)
    if not okC or cs ~= -1 then return nil end -- in creation: the tutorial's own rule stands
    local okS, script = pcall(env.getLocalScript, door)
    if not okS or not script then return nil end
    local okR, rid = pcall(function() return string.lower(tostring(script.recordId)) end)
    if not (okR and seal.PASS_DOORS[rid]) then return nil end
    local okT, tp = pcall(env.door.isTeleport, door)
    if not (okT and tp) then return nil end
    local okL, locked = pcall(function() return env.lockable.isLocked(door) end)
    if okL and locked then return nil end -- a lock is the engine's to refuse
    local okD, cell, pos, rot = pcall(function() return env.door.destCell(door), env.door.destPosition(door), env.door.destRotation(door) end)
    if not okD or not cell then return nil end
    if not pcall(env.teleport, actor, cell, pos, rot) then return nil end
    state.log[#state.log + 1] = rid .. '.passed'
    print('[mp] chargenseal: ' .. tostring(door.recordId) .. ' (' .. rid .. ') let a finished character through')
    return false
end

-- The objects to check for the player standing in `cell`: everything in a chargen interior
-- (actors, the hatch, the barrel, the bed), the NPCs of the 3x3 exterior grid (the dock guard
-- stands in Seyda Neen), nothing in any other interior.
function seal.candidates(cell, env)
    local out = {}
    local function add(c, npcsOnly)
        local ok, list = pcall(function() return npcsOnly and c:getAll(env.types.NPC) or c:getAll() end)
        if ok and list then for _, o in ipairs(list) do out[#out + 1] = o end end
    end
    if not cell then return out end
    if cell.isExterior then
        for dx = -1, 1 do for dy = -1, 1 do
            local ok, c = pcall(env.exteriorCell, cell.gridX + dx, cell.gridY + dy)
            if ok and c then add(c, true) end
        end end
    elseif env.isChargenCell(cell.name) then
        add(cell, false)
    end
    return out
end

-- Once a frame (global onUpdate). env: { player, chargenState() -> number|nil, isSystem, cellKey,
-- isChargenCell, exteriorCell(x, y), types, getLocalScript }.
function seal.tick(now, env)
    if env.isSystem then return 0 end
    local player = env.player
    if not player then return 0 end
    local key = env.cellKey
    if key ~= state.cellKey then
        state.cellKey = key
        state.untilT = now + seal.WINDOW_S
        state.nextT = now
    end
    if now > state.untilT or now < state.nextT then return 0 end
    state.nextT = now + seal.RESCAN_S
    local okC, cs = pcall(env.chargenState)
    if okC and type(cs) == 'number' and cs >= 0 then state.sawCreation = true end
    if not okC or cs ~= -1 then return 0 end -- still creating (or unknown): the opening is theirs
    local n = 0
    local okP, cell = pcall(function() return player.cell end)
    -- Finding 268: a returning character's first load of each chargen room this session.
    if okP and cell and not cell.isExterior and not state.sawCreation and env.isChargenCell(cell.name) then
        local ck = string.lower(tostring(cell.name))
        if not state.stripped[ck] then
            local got = seal.stripRoom(cell, env)
            if got ~= nil then state.stripped[ck] = true end
        end
    end
    for _, obj in ipairs(seal.candidates(okP and cell or nil, env)) do
        n = n + seal.sealObject(obj, env.getLocalScript)
        if env.lockable then n = n + seal.unlockObject(obj, env) end
    end
    state.written = state.written + n
    return n
end

return seal
