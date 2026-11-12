-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
-- OT3-273 (client pass): WHOSE STORY THIS PLAYER IS IN, for the page. PLAYER context.
--
-- The server decides whose world a party member sees (server/src/phase/partyphase.ts) and says
-- so twice: PhaseShift at the moment it changes ({reason, viewing, anchor, anchorName,
-- youAnchor, offBy?, quests?, stages?}) and PartyState.phase on every party change (the same
-- anchor fields). This module folds BOTH into one table, `partyWorld`, the one source the page
-- draws the party-frame line, the toast and the Stories panel from:
--   { inParty, viewing = 'own'|'party', anchorId, anchorName, youAnchor,
--     differingQuests = { {id, name, mine, theirs}, ... }, offBy, reason, at, seq, refused }
-- seq bumps once per PhaseShift (the page toasts on a new seq). refused = { target, n } when a
-- server refusal said the target is absent in the current story (absent_in_phase); n bumps per refusal.
-- Pure: the engine reads (quest names, our own stages) are passed in, so run.lua drives it.
local M = {}

M.MAX_QUESTS = 5 -- the server lists at most five differing quests (social.ts phaseFields)

local REASONS = { joined = true, anchor_changed = true, left_party = true, anchor_offline = true,
    apart = true, you_anchor = true }

-- 'ms_fargothring' -> 'Ms fargothring': readable enough when this client has no record for it.
function M.cleanId(id)
    local s = tostring(id or ''):gsub('[_%-]+', ' '):gsub('^%s+', ''):gsub('%s+$', '')
    if s == '' then return 'Unknown quest' end
    return s:sub(1, 1):upper() .. s:sub(2)
end

-- The quest's journal name from the engine (core.dialogue.journal.records[id].questName),
-- nil when this build or this game data does not know it.
function M.engineName(id)
    local ok, name = pcall(function()
        local core = require('openmw.core')
        local rec = core.dialogue.journal.records[id]
        return rec and rec.questName
    end)
    if ok and type(name) == 'string' and name ~= '' then return name end
    return nil
end

function M.questName(id, lookup)
    local ok, name = pcall(lookup or M.engineName, id)
    if ok and type(name) == 'string' and name ~= '' then return name end
    return M.cleanId(id)
end

function M.new()
    return { inParty = false, viewing = 'own', youAnchor = false, differingQuests = {}, seq = 0, at = 0 }
end

local function num(v) return type(v) == 'number' and v or nil end

-- The anchor fields both events share (PartyState.phase / the PhaseShift body).
local function applyPhase(st, ph, lookup, myStage)
    if type(ph) ~= 'table' or type(ph.anchorName) ~= 'string' then return end
    st.anchorId = type(ph.anchor) == 'string' and ph.anchor or nil
    st.anchorName = ph.anchorName
    st.youAnchor = ph.youAnchor == true
    st.offBy = num(ph.offBy)
    local list = {}
    if type(ph.quests) == 'table' then
        local stages = type(ph.stages) == 'table' and ph.stages or {}
        for i, id in ipairs(ph.quests) do
            if i > M.MAX_QUESTS then break end
            if type(id) == 'string' and id ~= '' then
                local s = type(stages[id]) == 'table' and stages[id] or {}
                local mine = num(s[1])
                if mine == nil and myStage then
                    local ok, v = pcall(myStage, id)
                    mine = ok and num(v) or nil
                end
                list[#list + 1] = { id = id, name = M.questName(id, lookup), mine = mine, theirs = num(s[2]) }
            end
        end
    end
    st.differingQuests = list
    if st.youAnchor then st.viewing = 'own' end
end

local function clearAnchor(st)
    st.anchorId, st.anchorName, st.youAnchor, st.offBy = nil, nil, false, nil
    st.differingQuests = {}
    st.refused = nil
end

function M.fromShift(st, data, now, lookup, myStage)
    if type(data) ~= 'table' then return st end
    st.seq = st.seq + 1
    st.at = num(now) or 0
    st.reason = REASONS[data.reason] and data.reason or 'joined'
    st.viewing = data.viewing == 'party' and 'party' or 'own'
    if st.reason == 'left_party' then
        st.inParty = false
        clearAnchor(st)
    else
        st.inParty = true
        applyPhase(st, data, lookup, myStage)
    end
    if st.viewing == 'own' then st.refused = nil end
    return st
end

function M.fromPartyState(st, data, lookup, myStage)
    if type(data) ~= 'table' then return st end
    if (num(data.id) or 0) == 0 then
        st.inParty = false
        st.viewing = 'own'
        clearAnchor(st)
        return st
    end
    st.inParty = true
    applyPhase(st, data.phase, lookup, myStage)
    return st
end

-- A server refusal for something absent in the story we are in. Only meaningful while we see
-- someone else's world: in our own, absence is our own story and the usual notice says so.
function M.refused(st, target)
    if not st.inParty or st.viewing ~= 'party' or type(target) ~= 'string' or target == '' then return false end
    st.refusedN = (st.refusedN or 0) + 1
    st.refused = { target = target, n = st.refusedN }
    return true
end

-- The `phaseShift` value the scenario harness reads (wasm-build/mp-scenarios).
function M.shiftView(st)
    return { viewing = st.viewing, anchorName = st.anchorName, reason = st.reason, at = st.at }
end

return M
