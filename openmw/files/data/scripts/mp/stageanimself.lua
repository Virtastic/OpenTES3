-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
-- OT3-1063 finding 186: attached by scripts/mp/stageanims.lua to an object whose quest stage left
-- it at the end of a one-shot group (Akulakhan's Death1). Puts the group at its last frame and
-- holds it there (startPoint 1, no auto-disable), on attach and on every activation: the played
-- state a save would have kept.
local self = require('openmw.self')
local anim = require('openmw.animation')
local guard = require('scripts.mp.guard')

local group = nil

local function hold()
    if not group then return end
    local ok, err = pcall(function()
        if not anim.hasAnimation(self) or not anim.hasGroup(self, group) then return end
        anim.playBlended(self, group, {
            priority = anim.PRIORITY.Scripted, startPoint = 1, loops = 0, autoDisable = false,
        })
        print('[mp] stageanim held ' .. tostring(self.recordId) .. ' ' .. group .. ' completion='
            .. tostring(anim.getCompletion(self, group)))
    end)
    if not ok then print('[mp] stageanim ' .. tostring(group) .. ' failed: ' .. tostring(err)) end
end

return guard.script({
    engineHandlers = {
        onInit = function(data) group = data and data.group; hold() end,
        onActive = hold,
        onSave = function() return { group = group } end,
        onLoad = function(data) group = data and data.group end,
    },
    eventHandlers = {
        MP_StageAnimEnd = function(e) group = e and e.group or group; hold() end,
    },
})
