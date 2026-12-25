-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-1849 (finding 436): A CHOICE MENU IS KEPT UNTIL IT IS ANSWERED.
--
-- A retail line can write a journal stage and open a choice menu at once (EB_Express 10, EB_Deed
-- 20), and at that stage its topic never offers the menu again. Vanilla never needs it to: an open
-- menu cannot be left. Here it can be: the page closes, the connection drops, the character dies,
-- and a party friend is credited the stage without ever seeing the menu. The same goes for a line
-- that takes an item and then asks: Caius Cosades takes the package and offers "Yes" / "No", and to
-- a player without the package he has only a Goodbye, at the first step of the main quest.
--
-- So such a menu is told to the server (DialogueMenu), which keeps it on the character and gives it
-- to a credited friend, and to the engine (mp.setOpenMenu): the next talk with that NPC opens it in
-- place of the greeting, while the quest is still at the menu's stage (dialoguemanagerimp.cpp).
--
-- Finding 884: such a menu names the item and what the pack held after it (item, left). This event goes
-- out at once and outlives the page, the pack is a 2 s diff that does not: a page closed in between
-- left the character with the item AND the menu it paid for. The server keeps the menu only with its
-- payment (quests.ts packDeclared).
--
-- Global-script context only (the outbox lives there). player.lua hands every greeting and topic
-- line over as mpDialogueLine.

local M = {}

local menus = {} -- speaker record id -> { topic, info, quest =, stage = } (no quest: an item was taken: item =, left =)

--- (pure) What a result script does to a menu: { menu =, quest =, stage =, takes = the player's item, lower case }.
function M.parse(script)
    local out = { menu = false }
    if type(script) ~= 'string' then return out end
    local bye = false
    for raw in (script .. '\n'):gmatch('([^\r\n]*)[\r\n]') do
        local l = raw:gsub(';.*$', ''):lower()
        if l:match('^%s*choice[%s,"]') then out.menu = true end
        if l:match('^%s*goodbye%s*$') then bye = true end
        local took = l:match('^%s*"?player"?%s*%->%s*removeitem[%s,]+"([^"]+)"') or l:match('^%s*"?player"?%s*%->%s*removeitem[%s,]+([^%s,"]+)')
        out.takes = out.takes or took
        local q, n = l:match('^%s*journal[%s,]+"([^"]+)"[%s,]+(%d+)')
        if not q then q, n = l:match('^%s*journal[%s,]+([^%s,"]+)[%s,]+(%d+)') end
        if q and not out.quest then out.quest, out.stage = q, tonumber(n) end
    end
    if bye then out.menu = false end
    return out
end

--- (pure) One greeting or topic line, already spoken. `kept` is the table of open menus, `env` tells
--- the server (send) and the engine (set). A menu with a stage, or one
--- asked after taking an item, is kept; the next question of the
--- same talk takes its place at that stage; any other line of that speaker is the answer.
function M.line(kept, env, l)
    local p, cur = M.parse(l.script), kept[l.npc]
    local m
    if p.menu and p.quest then
        m = { topic = l.topic, info = l.info, quest = p.quest, stage = p.stage }
    elseif p.menu and (cur or p.takes) then
        m = { topic = l.topic, info = l.info, quest = cur and cur.quest, stage = cur and cur.stage, item = cur and cur.item, left = cur and cur.left }
        if p.takes and not m.quest then m.item, m.left = p.takes, env.count and env.count(p.takes) end
        if not m.left then m.item = nil end
    end
    if m == nil and cur == nil then return end
    if m and cur and m.topic == cur.topic and m.info == cur.info and m.quest == cur.quest and m.stage == cur.stage then return end
    kept[l.npc] = m
    env.send(l.npc, m)
    env.set(l.npc, m)
end

local function setEngine(npc, m)
    local mp = require('openmw.mp')
    if not mp.setOpenMenu then return end -- an older engine: the server still keeps it
    if m then mp.setOpenMenu(npc, m.topic, m.info, m.quest, m.stage) else mp.setOpenMenu(npc) end
end

local env = {
    set = setEngine,
    -- Read a frame after the line's script ran: what the payment left.
    count = function(item)
        local ok, n = pcall(function()
            return require('openmw.types').Actor.inventory(require('openmw.world').players[1]):countOf(item)
        end)
        return ok and n or nil
    end,
    send = function(npc, m) require('scripts.mp.outbox').send('DialogueMenu', { npc = npc, menu = m }) end,
}

local function scriptOf(kind, record, infoId)
    local rec = require('openmw.core').dialogue[kind].records[record]
    for _, info in ipairs(rec and rec.infos or {}) do
        if info.id == infoId then return info.resultScript end
    end
end

--- Not joined: this character's menus are the server's to send again.
function M.reset()
    for npc in pairs(menus) do setEngine(npc, nil) end
    menus = {}
end

M.handlers = {
    mpDialogueLine = function(d)
        if type(d) ~= 'table' or type(d.npc) ~= 'string' or d.npc == '' then return end
        if d.kind ~= 'greeting' and d.kind ~= 'topic' then return end
        M.line(menus, env, { npc = d.npc:lower(), topic = d.record:lower(), info = d.info, script = scriptOf(d.kind, d.record, d.info) })
    end,
    -- The menus still open for this character: at join, and when party credit hands one over.
    MP_DialogueMenus = function(data)
        for _, m in ipairs(type(data) == 'table' and data.menus or {}) do
            if type(m) == 'table' and type(m.npc) == 'string' then
                menus[m.npc] = { topic = m.topic, info = m.info, quest = m.quest, stage = m.stage }
                setEngine(m.npc, menus[m.npc])
            end
        end
    end,
}

return M
