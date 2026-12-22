-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
-- OT3-1063 finding 186: A QUEST STAGE'S ONE-SHOT ANIMATION IS PUT BACK ON EVERY CELL LOAD.
-- EndGame (the Heart destroyed) plays Death1 on Akulakhan and on the chamber's bridge once, and
-- stops itself. Vanilla keeps the played group in the save (RefData::mAnimationState); a browser
-- client never loads a save, so after a relog the wreck stood whole again. The character's journal
-- stage IS the per-character fact (it is restored at join): when an object listed here becomes
-- active and this character's journal is at or past the stage, the group is put at its end
-- (scripts/mp/stageanimself.lua, attached to the object). Friends are not touched: each client reads
-- its own journal.
--
-- LIST must equal the scanner's terminalStageAnims over the retail scripts (server/tools/scan-quests.mjs;
-- server/test/stageanims.test.ts holds them equal). target nil = the object the script runs on.
local M = {}

M.SELF_SCRIPT = 'scripts/mp/stageanimself.lua'

M.LIST = {
    { script = 'endgame', target = 'in_akulakhan00', group = 'death1', quest = 'c3_destroydagoth', index = 20 },
    { script = 'endgame', target = 'in_dagoth_bridge00', group = 'death1', quest = 'c3_destroydagoth', index = 20 },
}

local byTarget, byScript
local function index()
    if byTarget then return end
    byTarget, byScript = {}, {}
    for _, e in ipairs(M.LIST) do
        if e.target then byTarget[e.target] = byTarget[e.target] or {}; table.insert(byTarget[e.target], e)
        else byScript[e.script] = byScript[e.script] or {}; table.insert(byScript[e.script], e) end
    end
end

-- Listed objects that became active while this character's journal did not (yet) reach their stage.
-- A relog into the chamber loads the cell BEFORE MP_JournalSync restores the journal, so the first
-- onObjectActive always reads stage 0 (proof 13: s1579 logged no hold at all). M.recheck(), called
-- once the journal is synced, runs them again.
local waiting = {} -- by id: every handle the engine hands out is a new one (OT3-2543)

local function lower(s) return type(s) == 'string' and string.lower(s) or nil end

-- The group this object must hold at its end for a character whose journal reads stageOf(quest),
-- or nil. recordScript: the object's own mwscript id (for target-less entries).
function M.wanted(recordId, recordScript, stageOf)
    index()
    local rows = byTarget[lower(recordId) or ''] or byScript[lower(recordScript) or ''] or nil
    if not rows then return nil end
    for _, e in ipairs(rows) do
        local st = tonumber(stageOf(e.quest)) or 0
        if st >= e.index then return e.group end
    end
    return nil
end

-- global onObjectActive. known: optional quest -> stage of the journal the server restored (quests.lua's
-- cache), read beside the engine's own stage: an apply can still be queued when the recheck runs.
function M.onObjectActive(obj, known)
    local world = require('openmw.world')
    local types = require('openmw.types')
    if not obj or not obj.recordId then return false end
    index()
    local rid = lower(obj.recordId)
    local recScript = nil
    if not byTarget[rid] then
        if next(byScript) == nil then return false end
        local ok, rec = pcall(function() return obj.type.record(obj) end)
        recScript = ok and rec and lower(rec.mwscript) or nil
        if not recScript or not byScript[recScript] then return false end
    end
    local player = world.players and world.players[1]
    local quests = player and types.Player.quests(player) or {}
    local group = M.wanted(rid, recScript, function(q)
        local qq = quests[q]
        local st = qq and qq.stage or 0
        local k = known and tonumber(known(q)) or 0
        return math.max(st, k or 0)
    end)
    if not group then waiting[obj.id] = obj; return false end
    waiting[obj.id] = nil
    print('[mp] stageanim hold ' .. rid .. ' ' .. group)
    if obj:hasScript(M.SELF_SCRIPT) then
        obj:sendEvent('MP_StageAnimEnd', { group = group })
    else
        obj:addScript(M.SELF_SCRIPT, { group = group })
    end
    return true
end

-- quests.lua, right after MP_JournalSync is applied: hold what the journal now says was played.
function M.recheck(known)
    if next(waiting) == nil then return 0 end
    local list = waiting
    waiting = {}
    local n = 0
    for _, obj in pairs(list) do
        local okv, valid = pcall(function() return obj:isValid() and obj.cell ~= nil end)
        if okv and valid and M.onObjectActive(obj, known) then n = n + 1 end
    end
    return n
end

return M
