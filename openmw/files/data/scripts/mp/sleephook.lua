-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-714: THE sleep: HOOK SLEEPS THE WAY THE REST WINDOW DOES, ACROSS FRAMES.
--
-- The hook used to rest every hour inside one Lua call (mp.restHours(h, true)). GetPCSleep is
-- the rest window's "sleeping and its time advancer is running", which a real rest holds for
-- every frame it lasts, and no MWScript ever ran inside that one call: VampireCheck's day-3
-- wake, dbattackScript's ambush, wildhuntStartScript, the dream and totem scripts never saw a
-- sleeping player in the harness (s458, s725, s728). Worse, VampireCheck counts a day each
-- frame Day differs from the day it last saw, so 72 hours in one call counted ONE day.
--
-- Now: start() holds the engine's hook flag (mp.sleepHook 'start': GetPCSleep reads 1, a
-- WakeUpPC ends it), and each frame tick() rests one hour, as the window does at 60 fps. The
-- first frame rests nothing (the window fades out before its first hour) and the frame after
-- the last hour still reads asleep (the window stops on the frame after), so a script sees the
-- player asleep before and after every hour. A WakeUpPC (the flag reads 'woken') or a death
-- ends the sleep early; the mirror says how many hours were slept.
--
-- What each hour healed is BANKED into identity's claim, never measured (backlog 460: a peer
-- report in the same frame overwrites the raise before a read could see it).
--
-- Real players never come here: the rest window is C++ (mwgui/waitdialog.cpp) and multiplayer
-- never pauses a menu (player.lua disableMenuPause), so its frames run every script.
local M = {}

---@param d table { mp, bank = function(gains), report = function(text), isDead = function() }
function M.new(d)
    local run = nil -- { left = hours to rest, slept = hours rested, fresh = no frame seen yet }
    local h = {}

    local function finish(text)
        pcall(d.mp.sleepHook, 'stop')
        run = nil
        d.report(text)
    end

    local function restOne()
        local ok, healed = pcall(d.mp.restHours, 1, true)
        if not ok then return false end
        if type(healed) == 'table' then d.bank(healed) end
        return true
    end

    function h.start(hours)
        hours = math.max(0, math.min(math.floor(tonumber(hours) or 0), 24 * 7))
        if run then finish(tostring(run.slept)) end -- a second sleep: ends the first, as said
        local okS, state = pcall(d.mp.sleepHook, 'start')
        if not okS or state ~= 'sleeping' then
            -- An engine without the binding: the old inline rest (no frame sees the sleep).
            local ok, healed = pcall(d.mp.restHours, hours, true)
            if ok and type(healed) == 'table' then d.bank(healed) end
            d.report(ok and tostring(hours) or '-1')
            return false
        end
        run = { left = hours, slept = 0, fresh = true }
        return true
    end

    function h.tick()
        if not run then return end
        if run.fresh then run.fresh = false; return end
        local okS, state = pcall(d.mp.sleepHook, 'state')
        if not okS or state ~= 'sleeping' or run.left <= 0 or d.isDead() then
            return finish(tostring(run.slept))
        end
        if not restOne() then return finish('-1') end
        run.left = run.left - 1
        run.slept = run.slept + 1
    end

    function h.active() return run ~= nil end
    return h
end

return M
