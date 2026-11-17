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
-- the deck's trapdoor, jailed at the census office's PrisonMarker, near the dock guard -- meets
-- the opening at state 0: Jiub says his line and opens the NAME window, the escort walks up and
-- puts up the movement box, the dock guard takes the controls and opens the RACE window,
-- Socucius Ergalla takes the controls for the class interview.
--
-- Whether creation is over is the engine's own answer, chargenstate == -1 (CharGenDoorExit-
-- Captain sets it as you leave; a returning character boots with it). While that holds, each
-- opening actor's script in reach is put in the state vanilla leaves it in once the tutorial is
-- past it (the state its own script ends on: -1 / done 1), on THIS engine only. A character
-- still in creation (chargenstate >= 0) is never touched, so no step they have not done is
-- skipped. Never on the sim peer. Door scripts are left alone: their done flag also stops them
-- passing the activation on, so a sealed door would never open.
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
    chargenstatssheet = { state = 20 },     -- the papers' inventory-menu boxes
}

seal.WINDOW_S = 10   -- how long after entering a cell its actors are checked (cells stream in)
seal.RESCAN_S = 0.5

local state = { cellKey = nil, untilT = 0, nextT = 0, written = 0, log = {} }
seal._state = state -- test handle

function seal.reset()
    state.cellKey, state.untilT, state.nextT, state.written = nil, 0, 0, 0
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
    if not okC or cs ~= -1 then return 0 end -- still creating (or unknown): the opening is theirs
    local n = 0
    local okP, cell = pcall(function() return player.cell end)
    for _, obj in ipairs(seal.candidates(okP and cell or nil, env)) do
        n = n + seal.sealObject(obj, env.getLocalScript)
    end
    state.written = state.written + n
    return n
end

return seal
